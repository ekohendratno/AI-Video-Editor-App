"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import Link from "next/link"
import { Trash2Icon } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import { PillButton } from "@/components/brand/pill-button"
import { FormatFrame } from "@/components/new-project/format-frame"
import { NewProjectButton } from "@/components/new-project/new-project-button"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { deleteProjectMutationFn, getProjectsQueryFn, queryKeys } from "@/lib/api"
import { formatLength } from "@/lib/project/formats"
import { timeAgo } from "@/lib/time"
import type { Project } from "@/types/project"

export function ProjectList() {
  const { data: projects, isPending, isError, error, refetch } = useQuery({
    queryKey: queryKeys.projects,
    queryFn: getProjectsQueryFn,
  })

  if (isPending) {
    return (
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3" aria-busy>
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="h-[248px] animate-pulse rounded-[22px] bg-card" />
        ))}
      </div>
    )
  }

  if (isError) {
    return (
      <div className="rounded-[28px] border border-border bg-card px-6 py-14 text-center">
        <p className="text-[17px] font-semibold">Couldn’t load your projects.</p>
        <p className="mt-2 text-[15px] text-muted-foreground">{error.message}</p>
        <PillButton variant="secondary" className="mt-6" onClick={() => refetch()}>
          Try again
        </PillButton>
      </div>
    )
  }

  if (projects.length === 0) return <EmptyState />

  return (
    <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {projects.map((project) => (
        <ProjectCard key={project.id} project={project} />
      ))}
    </div>
  )
}

function ProjectCard({ project }: { project: Project }) {
  const queryClient = useQueryClient()
  const [confirming, setConfirming] = useState(false)
  const remove = useMutation({
    mutationFn: () => deleteProjectMutationFn(project.id),
    onSuccess: ({ cleanupWarning }) => {
      queryClient.setQueryData<Project[]>(queryKeys.projects, (projects) => projects?.filter((item) => item.id !== project.id))
      queryClient.removeQueries({ queryKey: queryKeys.project(project.id) })
      setConfirming(false)
      if (cleanupWarning) {
        toast.warning("Project deleted, but some local export files could not be removed.")
      } else {
        toast.success("Project deleted", { description: "Its timeline and export history have been removed." })
      }
    },
    onError: (error) => toast.error("Couldn’t delete this project.", { description: error.message }),
  })

  return (
    <>
      <article className="group relative overflow-hidden rounded-[22px] border border-border bg-card transition-colors hover:border-foreground/15">
        <Link
          href={`/app/editor/${project.id}`}
          aria-label={`Open project ${project.name}`}
          className="block rounded-[22px] outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <div className="aspect-video bg-muted/70 transition-colors group-hover:bg-muted">
            <FormatFrame format={project.format} />
          </div>
          <div className="px-5 py-4">
            <p className="truncate pr-8 text-[17px] font-semibold">{project.name}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {project.format} · {formatLength(project.durationInFrames, project.fps)} · Edited {timeAgo(project.updatedAt)}
            </p>
          </div>
        </Link>
        <button
          type="button"
          aria-label={`Delete project ${project.name}`}
          title="Delete project"
          onClick={() => setConfirming(true)}
          className="absolute top-3 right-3 z-10 grid size-9 place-items-center rounded-xl border border-border/70 bg-background/90 text-muted-foreground opacity-100 shadow-sm backdrop-blur transition-colors hover:border-destructive/40 hover:bg-destructive hover:text-destructive-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
        >
          <Trash2Icon className="size-4" />
        </button>
      </article>

      <AlertDialog open={confirming} onOpenChange={(open) => !remove.isPending && setConfirming(open)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{project.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes the project, its timeline, and export history. Files previously uploaded to ImageKit are not deleted.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={remove.isPending}
              onClick={(event) => {
                event.preventDefault()
                remove.mutate()
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {remove.isPending ? "Deleting…" : "Delete project"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

function EmptyState() {
  return (
    <section className="rounded-[28px] border border-border bg-card px-6 py-20 text-center">
      <h2 className="font-(family-name:--font-display) text-3xl font-extrabold tracking-[-0.03em]">
        Nothing here yet.
      </h2>
      <p className="mx-auto mt-4 max-w-md text-[17px] leading-relaxed text-muted-foreground">
        Make a project and describe the video to Claude. Or open the demo to see one already built.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <NewProjectButton variant="secondary">New project</NewProjectButton>
        {/* The demo is display-only in v1 (see the plan). */}
        <PillButton variant="secondary">Open the demo</PillButton>
      </div>
    </section>
  )
}
