import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

(pdfjsLib as any).GlobalWorkerOptions.workerSrc = pdfWorkerSrc;

const MAX_PDF_PAGES = 30;
const MAX_EXTRACTED_CHARS = 12000;

const decodeBase64ToUint8Array = (base64: string) => {
  const clean = base64.replace(/\s/g, '');
  const raw = atob(clean);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    bytes[i] = raw.charCodeAt(i);
  }
  return bytes;
};

const normalizeText = (text: string) =>
  text
    .replace(/\u0000/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

export const extractTextFromPdfBase64 = async (pdfBase64: string): Promise<string> => {
  if (!pdfBase64?.trim()) return '';

  const pdfData = decodeBase64ToUint8Array(pdfBase64);
  const loadingTask = pdfjsLib.getDocument({
    data: pdfData
  } as any);

  const pdf = await loadingTask.promise;
  const pageCount = Math.min(pdf.numPages, MAX_PDF_PAGES);
  const chunks: string[] = [];

  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const textContent = await page.getTextContent();
    const pageText = textContent.items
      .map((item: any) => (typeof item?.str === 'string' ? item.str : ''))
      .join(' ')
      .trim();

    if (pageText) {
      chunks.push(`[Page ${pageNumber}] ${pageText}`);
    }

    const current = chunks.join('\n');
    if (current.length >= MAX_EXTRACTED_CHARS) break;
  }

  await pdf.destroy();
  return normalizeText(chunks.join('\n')).slice(0, MAX_EXTRACTED_CHARS);
};
