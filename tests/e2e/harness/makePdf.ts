// Builds a PDF by hand, so the tests need no PDF files (test PDFs are often copyrighted).
// A Japanese book (`japanese`): every page is Japanese, except page 3, which is only code and a
// web address, as pages in books about programming are.
// With `lists`: every page has a bulleted and a numbered list with nothing but the marks to tell
// the items apart.
// Without `outline`: every page is a chapter heading and paragraphs of ordinary English.
// With it: each page shows its number in large type (page 3 is landscape), and there is a table
// of contents covering nesting, a closed entry, a named destination and an entry that points
// nowhere, plus links on page 2 and web addresses that are only printed on page 6. Page 8 has a
// line of Japanese in a font that names its character table instead of carrying it, as
// Japanese books often do.
export function makePdf(
  pageCount: number,
  {
    outline: withOutline = false,
    info,
    japanese: japaneseBook = false,
    printedNumbers = false,
    lists = false,
  }: { outline?: boolean; info?: { title: string; author: string }; japanese?: boolean; printedNumbers?: boolean; lists?: boolean } = {},
): Uint8Array {
  const objs: string[] = [];
  const kids: number[] = [];
  objs[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  // The text goes in as UTF-16 codes; which glyph each code means is in the table "UniJIS-UTF16-H".
  objs[4] = "<< /Type /Font /Subtype /Type0 /BaseFont /HeiseiMin-W3 /Encoding /UniJIS-UTF16-H /DescendantFonts [5 0 R] >>";
  objs[5] =
    "<< /Type /Font /Subtype /CIDFontType0 /BaseFont /HeiseiMin-W3 /CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 2 >> /FontDescriptor 6 0 R /DW 1000 >>";
  objs[6] =
    "<< /Type /FontDescriptor /FontName /HeiseiMin-W3 /Flags 6 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 >>";
  const codes = (text: string) => [...text].map((c) => c.charCodeAt(0).toString(16).padStart(4, "0")).join("");
  const japanese =
    ` BT /F2 24 Tf 100 300 Td <${codes("これは日本語のページです。")}> Tj ET` +
    ` BT /F2 24 Tf 100 260 Td <${codes("翻訳はいりません。")}> Tj ET`;
  let next = 7;
  for (let i = 1; i <= pageCount; i++) {
    const [w, h] = i === 3 ? [792, 612] : [612, 792];
    const pageId = next++, contentId = next++;
    // Printed addresses: one ending a sentence, one broken over two lines at a hyphen.
    const printed =
      withOutline && i === 6
        ? " BT /F1 12 Tf 100 400 Td (See https://example.org/plain.) Tj ET" +
          " BT /F1 12 Tf 100 380 Td (Read https://example.org/back-of-the-) Tj ET BT /F1 12 Tf 100 366 Td (envelope.html [2] next) Tj ET"
        : "";
    const stream = withOutline
      ? `BT /F1 72 Tf 100 ${h - 200} Td (Page ${i}) Tj ET BT /F1 24 Tf 100 100 Td (bottom of ${i}) Tj ET${printed}${i === 8 ? japanese : ""}`
      : japaneseBook
        ? i === 3
          ? "BT /F1 11 Tf 72 700 Td (curl https://api.example.com/v1/users?limit=10) Tj ET BT /F1 11 Tf 72 680 Td (const users = await response.json\\(\\);) Tj ET"
          : ` BT /F2 12 Tf 72 700 Td <${codes("これは日本語で書かれた本のページです。")}> Tj ET` +
            ` BT /F2 12 Tf 72 680 Td <${codes("プログラムの作り方を、やさしく説明しています。")}> Tj ET`
        : lists
          ? listPage()
          : prose(i, h);
    const annots = withOutline && i === 2 ? " /Annots LINKS" : "";
    objs[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R${annots} >>`;
    objs[contentId] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
    kids.push(pageId);
  }
  objs[2] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${pageCount} >>`;
  const dest = (page: number) => `[${kids[page - 1]} 0 R /XYZ null null null]`;
  let catalogExtra = "";
  if (withOutline) {
    const id = () => next++;
    const root = id(), ch1 = id(), s11 = id(), s12 = id(), ch2 = id(), s21 = id(), ch3 = id(), notes = id();
    objs[root] = `<< /Type /Outlines /First ${ch1} 0 R /Last ${notes} 0 R /Count 6 >>`;
    objs[ch1] = `<< /Title (Chapter 1) /Parent ${root} 0 R /Next ${ch2} 0 R /First ${s11} 0 R /Last ${s12} 0 R /Count 2 /Dest ${dest(1)} >>`;
    objs[s11] = `<< /Title (Section 1.1) /Parent ${ch1} 0 R /Next ${s12} 0 R /Dest ${dest(2)} >>`;
    objs[s12] = `<< /Title (Section 1.2) /Parent ${ch1} 0 R /Prev ${s11} 0 R /Dest ${dest(4)} >>`;
    objs[ch2] = `<< /Title (Chapter 2) /Parent ${root} 0 R /Prev ${ch1} 0 R /Next ${ch3} 0 R /First ${s21} 0 R /Last ${s21} 0 R /Count -1 /Dest ${dest(10)} >>`;
    objs[s21] = `<< /Title (Section 2.1) /Parent ${ch2} 0 R /Dest ${dest(12)} >>`;
    objs[ch3] = `<< /Title (Chapter 3 by name) /Parent ${root} 0 R /Prev ${ch2} 0 R /Next ${notes} 0 R /Dest /ch3 >>`;
    objs[notes] = `<< /Title (Notes nowhere) /Parent ${root} 0 R /Prev ${ch3} 0 R >>`;
    catalogExtra = ` /Outlines ${root} 0 R /Dests << /ch3 ${dest(30)} >>`;
    const toPage5 = id(), web = id(), script = id();
    objs[toPage5] = `<< /Type /Annot /Subtype /Link /Rect [100 400 300 450] /Border [0 0 0] /Dest ${dest(5)} >>`;
    objs[web] = `<< /Type /Annot /Subtype /Link /Rect [100 300 300 350] /Border [0 0 0] /A << /S /URI /URI (https://example.com/) >> >>`;
    objs[script] = `<< /Type /Annot /Subtype /Link /Rect [100 200 300 250] /Border [0 0 0] /A << /S /URI /URI (javascript:alert(1)) >> >>`;
    objs[kids[1]] = objs[kids[1]].replace("LINKS", `[${toPage5} 0 R ${web} 0 R ${script} 0 R]`);
  }
  // Like a printed book: four pages of front matter numbered i to iv, then the text from 1.
  const pageLabels = printedNumbers ? " /PageLabels << /Nums [0 << /S /r >> 4 << /S /D >>] >>" : "";
  objs[1] = `<< /Type /Catalog /Pages 2 0 R${catalogExtra}${pageLabels} >>`;
  // What the PDF says about itself, where a book's real title is when its file name is not it.
  const infoId = info ? next++ : null;
  if (infoId) objs[infoId] = `<< /Title (${info!.title}) /Author (${info!.author}) >>`;
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let i = 1; i < objs.length; i++) { offsets[i] = out.length; out += `${i} 0 obj\n${objs[i]}\nendobj\n`; }
  const xref = out.length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < objs.length; i++) out += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R${infoId ? ` /Info ${infoId} 0 R` : ""} >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(out);
}

// Lines at one size and one distance, as many books set their lists. The second item is broken
// over two lines. (\\225 is a bullet in the font's own encoding.)
function listPage(): string {
  return [
    "Key features",
    "\\225 Fast startup on any machine",
    "\\225 Low memory use, also with a large",
    "library of books",
    "\\225 Works offline",
    "To install it:",
    "1. Download the app.",
    "2. Open the file.",
    "3. Drag it to Applications.",
  ]
    .map((line, i) => `BT /F1 11 Tf 72 ${700 - i * 14} Td (${line}) Tj ET`)
    .join(" ");
}

// A page of ordinary book text: a heading, then wrapped paragraphs with a gap between them.
function prose(page: number, h: number): string {
  const paragraphs = [
    "Design questions like this are open-ended. Consistent hashing is a special kind of hashing technique. When a hash table is resized, only a small part of the keys need to be moved. In contrast, most traditional hash tables move nearly all keys.",
    "This makes it useful for distributed caches, e.g. Amazon DynamoDB and Apache Cassandra. Servers can be added or removed without a large reshuffle of data.",
    "In this chapter we look at how it works, why virtual nodes help, and what to watch out for in practice.",
  ];
  const lines: string[] = [];
  let y = h - 90;
  lines.push(`BT /F1 20 Tf 72 ${y} Td (Chapter ${page}: Consistent Hashing) Tj ET`);
  y -= 40;
  for (const p of paragraphs) {
    let line = "";
    for (const w of p.split(" ")) {
      if ((line + " " + w).length > 70) { lines.push(`BT /F1 11 Tf 72 ${y} Td (${line}) Tj ET`); y -= 14; line = w; }
      else line = line ? line + " " + w : w;
    }
    lines.push(`BT /F1 11 Tf 72 ${y} Td (${line}) Tj ET`);
    y -= 28;
  }
  return lines.join(" ");
}
