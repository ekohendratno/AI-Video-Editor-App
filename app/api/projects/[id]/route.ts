import type { NextRequest } from "next/server"

import { errorResponse, getRequestSession, notFound, unauthorized } from "@/lib/api-route"
import { deleteProject, getProject } from "@/lib/projects"
import type { ProjectResponse } from "@/types/api"

export async function GET(request: NextRequest, ctx: RouteContext<"/api/projects/[id]">) {
  const session = await getRequestSession(request)
  if (!session) return unauthorized()

  const { id } = await ctx.params
  const project = await getProject(session.user.id, id)
  if (!project) return notFound("Project not found.")

  return Response.json({ project } satisfies ProjectResponse)
}

export async function DELETE(request: NextRequest, ctx: RouteContext<"/api/projects/[id]">) {
  const session = await getRequestSession(request)
  if (!session) return unauthorized()

  const { id } = await ctx.params
  const result = await deleteProject(session.user.id, id)
  if (result.status === "not-found") return notFound("Project not found.")
  if (result.status === "active-chat") {
    return errorResponse("Proyek tidak dapat dihapus saat AI masih bekerja atau menunggu persetujuan.", 409)
  }

  return Response.json({ deleted: true, cleanupWarning: result.cleanupWarning })
}
