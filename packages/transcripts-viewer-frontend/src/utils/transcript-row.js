// Ingestion encodes blank/incomplete lines as JSON strings. Valid records
// retain their original JSON text, including whitespace and repeated prompts.
export function transcriptRowText(content) {
  const parsed = JSON.parse(content)
  return typeof parsed === 'string' ? parsed : content
}
