export function runStatus(run) {
  if (run.ended == null && run.exit_code == null) return 'Open'
  if (run.exit_code === 0) return 'success'
  const parts = ['Stopped / failed']
  if (run.exit_code != null) parts.push(`exit ${run.exit_code}`)
  const cause = run.error ?? run.ended_by
  if (cause != null) parts.push(cause)
  return parts.join(' · ')
}
