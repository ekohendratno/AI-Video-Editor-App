# Video export storage

New exports are rendered by the local Trigger.dev worker and saved as
`storage/exports/<export-id>.mp4` by default. The Next.js app serves each completed file
through `/api/share/<export-id>/file`; the share link and editor download use that same URL.
The endpoint supports byte ranges so browser playback and seeking work without copying the
video into memory.

The app and worker must use the same persistent directory. Set `MOTION_EXPORTS_DIR` in
`.env.local` and in the worker environment if the default directory is unsuitable. The path
may be absolute or relative to the project root. The `storage/exports/` directory is ignored
by Git.

This local-disk setup is for development on one machine. A deployed Trigger.dev worker has
ephemeral storage that the web app cannot serve. Before deploying exports, configure a shared,
persistent object-storage backend (for example, S3-compatible storage); do not rely on the
worker's temporary filesystem.

Existing exports that already point to ImageKit remain available. New exports do not upload
MP4s or request ImageKit HLS renditions.
