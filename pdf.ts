import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
export async function extract(bytes: Uint8Array) {
  const task = getDocument({
    data: new Uint8Array(bytes),
    verbosity: 0,
    useSystemFonts: false,
    disableFontFace: true,
  });
  const doc = await task.promise;
  try {
    if (doc.numPages > 15) throw Error("Oversize");
    const pages: Record<string, string> = {};
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      for (const a of await page.getAnnotations())
        if (
          a.fieldName &&
          typeof a.fieldValue === "string" &&
          a.fieldValue.trim()
        )
          pages[a.fieldName] = a.fieldValue.trim();
    }
    return pages;
  } finally {
    await task.destroy();
  }
}
