import { extractText, getDocumentProxy } from "unpdf";
import { CaseImportError } from "./errors.js";

/**
 * Extracts merged text from a PDF. Only text-based PDFs are supported; a scan
 * without an OCR layer is rejected with a clear message.
 */
export async function extractPdfText(buffer: Uint8Array): Promise<string> {
  if (buffer.byteLength === 0) {
    throw new CaseImportError("The uploaded file is empty");
  }

  let pdf;

  try {
    pdf = await getDocumentProxy(buffer);
  } catch (error) {
    throw new CaseImportError("The uploaded file is not a readable PDF", { cause: error });
  }

  try {
    const { text } = await extractText(pdf, { mergePages: true });

    if (!text.trim()) {
      throw new CaseImportError(
        "The PDF contains no extractable text. Scanned documents need an OCR layer.",
      );
    }

    return text;
  } finally {
    await pdf.loadingTask.destroy();
  }
}
