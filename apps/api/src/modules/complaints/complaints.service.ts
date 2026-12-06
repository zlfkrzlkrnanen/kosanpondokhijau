import { BookingStatus, ComplaintStatus, Role, prisma, type Prisma } from "@pondok-hijau/database";
import { assertOwnerOrAdmin, isAdmin } from "../../lib/access.ts";
import { badRequest, forbidden, notFound } from "../../lib/errors.ts";
import { notify } from "../../lib/notify.ts";
import { buildMeta, toPagination } from "../../lib/pagination.ts";
import { userContactSelect } from "../../lib/selects.ts";
import type { AuthUser } from "../../types/express.ts";
import type {
  ComplaintsListQuery,
  CreateComplaintInput,
  RespondComplaintInput,
} from "./complaints.schemas.ts";

const COMPLAINABLE: BookingStatus[] = [BookingStatus.ACTIVE, BookingStatus.COMPLETED];

const complaintInclude = {
  kost: { select: { id: true, name: true, ownerId: true } },
  booking: { select: { id: true, code: true } },
  customer: { select: userContactSelect },
} satisfies Prisma.ComplaintInclude;

export async function createComplaint(customer: AuthUser, input: CreateComplaintInput) {
  const booking = await prisma.booking.findUnique({
    where: { id: input.bookingId },
    include: { kost: { select: { name: true, ownerId: true } } },
  });
  if (!booking || booking.customerId !== customer.id) throw notFound("Pemesanan tidak ditemukan");
  if (!COMPLAINABLE.includes(booking.status)) {
    throw badRequest("Keluhan hanya dapat diajukan untuk pemesanan yang sedang atau sudah selesai dihuni");
  }

  return prisma.$transaction(async (tx) => {
    const complaint = await tx.complaint.create({
      data: {
        bookingId: booking.id,
        kostId: booking.kostId,
        customerId: customer.id,
        title: input.title,
        description: input.description,
      },
    });
    await notify(
      {
        userId: booking.kost.ownerId,
        type: "COMPLAINT",
        title: "Keluhan baru",
        message: `${customer.name} mengajukan keluhan di ${booking.kost.name}: ${input.title}`,
        data: { complaintId: complaint.id, kostId: booking.kostId },
      },
      tx,
    );
    return complaint;
  });
}

export async function listComplaints(user: AuthUser, query: ComplaintsListQuery) {
  const pagination = toPagination(query);
  const scope: Prisma.ComplaintWhereInput = isAdmin(user)
    ? {}
    : user.role === Role.OWNER
      ? { kost: { ownerId: user.id } }
      : { customerId: user.id };
  const where: Prisma.ComplaintWhereInput = { ...scope, status: query.status, kostId: query.kostId };

  const [items, total] = await prisma.$transaction([
    prisma.complaint.findMany({
      where,
      include: complaintInclude,
      orderBy: { createdAt: "desc" },
      skip: pagination.skip,
      take: pagination.take,
    }),
    prisma.complaint.count({ where }),
  ]);
  return { items, meta: buildMeta(pagination, total) };
}

export async function getComplaint(user: AuthUser, id: string) {
  const complaint = await prisma.complaint.findUnique({ where: { id }, include: complaintInclude });
  if (!complaint) throw notFound("Keluhan tidak ditemukan");
  const allowed = isAdmin(user) || complaint.customerId === user.id || complaint.kost.ownerId === user.id;
  if (!allowed) throw forbidden();
  return complaint;
}

/** Pemilik/admin menanggapi: OPEN -> IN_PROGRESS -> RESOLVED. */
export async function respondToComplaint(user: AuthUser, id: string, input: RespondComplaintInput) {
  const complaint = await getComplaint(user, id);
  assertOwnerOrAdmin(user, complaint.kost.ownerId);
  if (complaint.status === ComplaintStatus.CLOSED) throw badRequest("Keluhan sudah ditutup");

  const status = input.status ?? (complaint.status === ComplaintStatus.OPEN ? ComplaintStatus.IN_PROGRESS : complaint.status);
  return prisma.$transaction(async (tx) => {
    const updated = await tx.complaint.update({
      where: { id },
      data: {
        status,
        response: input.response,
        resolvedAt: status === ComplaintStatus.RESOLVED ? new Date() : undefined,
      },
    });
    await notify(
      {
        userId: complaint.customerId,
        type: "COMPLAINT",
        title: "Keluhan Anda ditanggapi",
        message: `Keluhan "${complaint.title}" kini berstatus ${status}.`,
        data: { complaintId: id },
      },
      tx,
    );
    return updated;
  });
}

/** Customer menutup keluhan yang sudah diselesaikan. */
export async function closeComplaint(customer: AuthUser, id: string) {
  const complaint = await prisma.complaint.findUnique({ where: { id } });
  if (!complaint || complaint.customerId !== customer.id) throw notFound("Keluhan tidak ditemukan");
  if (complaint.status !== ComplaintStatus.RESOLVED) {
    throw badRequest("Hanya keluhan berstatus RESOLVED yang dapat ditutup");
  }
  return prisma.complaint.update({ where: { id }, data: { status: ComplaintStatus.CLOSED } });
}
