import { useEffect, useRef, useState } from "react";

import type { PDFDocumentProxy } from "@/lib/pdf/pdfjs";

type Props = {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  /** 1 means the page's own size in CSS pixels. */
  scale: number;
};

/** Draws one PDF page. Annotations will go in a separate layer on top, never into this canvas. */
export function PdfPageCanvas({ pdf, pageNumber, scale }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let cancelled = false;
    let renderTask: ReturnType<Awaited<ReturnType<PDFDocumentProxy["getPage"]>>["render"]> | null = null;

    (async () => {
      try {
        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;

        // Render at the screen's real pixel density so text stays sharp on Retina displays.
        const pixelRatio = window.devicePixelRatio || 1;
        const viewport = page.getViewport({ scale: scale * pixelRatio });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${Math.floor(viewport.width / pixelRatio)}px`;
        canvas.style.height = `${Math.floor(viewport.height / pixelRatio)}px`;

        renderTask = page.render({ canvas, viewport });
        await renderTask.promise;
        setError(null);
      } catch (e) {
        // A newer render replaced this one: not an error the user needs to see.
        if (cancelled || (e instanceof Error && e.name === "RenderingCancelledException")) return;
        setError(String(e));
      }
    })();

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pdf, pageNumber, scale]);

  if (error) {
    return <p className="text-destructive text-sm">Could not draw page {pageNumber}: {error}</p>;
  }
  return <canvas ref={canvasRef} className="bg-white shadow-md" />;
}
