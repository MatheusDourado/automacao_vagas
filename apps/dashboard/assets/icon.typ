// Regenerar: typst compile --format png --ppi <72*px/512> --input g=<230|170> icon.typ icon-<px>.png
// (g=230 ícones normais; g=170 maskable, glifo dentro da zona segura de 80%)
#set page(width: 512pt, height: 512pt, margin: 0pt, fill: rgb("#2f6bff"))
#set text(fill: white, weight: "bold", font: ("Helvetica Neue", "Arial"))
#align(center + horizon)[#text(size: int(sys.inputs.at("g", default: "230")) * 1pt, tracking: -4pt)[CO]]
