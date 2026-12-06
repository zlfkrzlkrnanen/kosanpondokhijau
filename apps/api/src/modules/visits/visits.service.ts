import { KostStatus, Role, VisitStatus, prisma, type Prisma } from "@pondok-hijau/database";
import { isAdmin } from "../../lib/access.ts";
import { badRequest, forbidden, notFound } from "../../lib/errors.ts";
import { notify } from "../../lib/notify.ts";
import { buildMeta, toPagination } from "../../lib/pagination.ts";
import { userContactSelect } from "../../lib/selects.ts";
import type { AuthUser } from "../../types/express.ts";
import type { CreateVisitInput, UpdateVisitInput, VisitsListQuery } from "./visits.schemas.ts";

type Actor = "manager" | "customer";

interface TransitionRule {
  from: VisitStatus[];
  by: Actor[];
}

/** Siapa boleh mengubah status survei dari status apa ke status apa. */
const RULES: Record<Exclude<VisitStatus, "REQUESTED">, TransitionRule> = {
  APPROVED: { from: [VisitStatus.REQUESTED, VisitStatus.RESCHEDULED], by: ["manager", "customer"] },
  RESCHEDULED: { from: [VisitStatus.REQUESTED, VisitStatus.APPROVED], by: ["manager"] },
  COMPLETED: { from: [VisitStatus.APPROVED, VisitStatus.RESCHEDULED], by: ["manager"] },
  CANCELLED: {
    from: [VisitStatus.REQUESTED, VisitStatus.APPROVED, VisitStatus.RESCHEDULED],
    by: ["manager", "customer"],
  },
};

const visitInclude = {
  kost: { select: { id: true, name: true, slug: true, address: true, ownerId: true } },
  customer: { select: userContactSelect },
} satisfies Prisma.VisitRequestInclude;

export async function createVisit(customer: AuthUser, input: CreateVisitInput) {
  const kost = await prisma.kost.findFirst({
    where: { id: input.kostId, status: KostStatus.ACTIVE, deletedAt: null },
    select: { id: true, name: true, ownerId: true },
  });
  if (!kost) throw notFound("Kost tidak ditemukan");

  return prisma.$transaction(async (tx) => {
    const visit = await tx.visitRequest.create({
      data: { kostId: kost.id, customerId: customer.id, scheduledAt: input.scheduledAt, notes: input.notes },
    });
    await notify(
      {
        userId: kost.ownerId,
        type: "VISIT",
        title: "Permintaan survei baru",
        message: `${customer.name} ingin survei ${kost.name}.`,
        data: { visitId: visit.id, kostId: kost.id },
      },
      tx,
    );
    return visit;
  });
}

export async function listVisits(user: AuthUser, query: VisitsListQuery) {
  const pagination = toPagination(query);
  const scope: Prisma.VisitRequestWhereInput = isAdmin(user)
    ? {}
    : user.role === Role.OWNER
      ? { kost: { ownerId: user.id } }
      : { customerId: user.id };
  const where: Prisma.VisitRequestWhereInput = { ...scope, status: query.status, kostId: query.kostId };

  const [items, total] = await prisma.$transaction([
    prisma.visitRequest.findMany({
      where,
      include: visitInclude,
      orderBy: { scheduledAt: "desc" },
      skip: pagination.skip,
      take: pagination.take,
    }),
    prisma.visitRequest.count({ where }),
  ]);
  return { items, meta: buildMeta(pagination, total) };
}

export async function updateVisit(user: AuthUser, id: string, input: UpdateVisitInput) {
  const visit = await prisma.visitRequest.findUnique({ where: { id }, include: visitInclude });
  if (!visit) throw notFound("Jadwal survei tidak ditemukan");

  const isManager = isAdmin(user) || visit.kost.ownerId === user.id;
  const isCustomer = visit.customerId === user.id;
  if (!isManager && !isCustomer) throw forbidden();
  const actor: Actor = isManager ? "manager" : "customer";

  const rule = RULES[input.status as keyof typeof RULES];
  if (!rule.by.includes(actor)) throw forbidden("Anda tidak dapat melakukan perubahan status ini");
  if (!rule.from.includes(visit.status)) {
    throw badRequest(`Survei berstatus ${visit.status} tidak dapat diubah ke ${input.status}`);
  }
  if (input.status === VisitStatus.RESCHEDULED && (!input.scheduledAt || input.scheduledAt <= new Date())) {
    throw badRequest("scheduledAt di masa depan wajib diisi untuk jadwal ulang");
  }

  // Pihak yang tidak melakukan perubahan diberi tahu
  const recipient = actor === "manager" ? visit.customerId : visit.kost.ownerId;
  return prisma.$transaction(async (tx) => {
    const updated = await tx.visitRequest.update({
      where: { id },
      data: {
        status: input.status,
        scheduledAt: input.status === VisitStatus.RESCHEDULED ? input.scheduledAt : undefined,
        ownerNotes: isManager ? input.ownerNotes : undefined,
      },
    });
    await notify(
      {
        userId: recipient,
        type: "VISIT",
        title: "Status survei diperbarui",
        message: `Survei ${visit.kost.name} kini berstatus ${input.status}.`,
        data: { visitId: id, kostId: visit.kostId },
      },
      tx,
    );
    return updated;
  });
}
