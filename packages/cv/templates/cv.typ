// ATS-friendly: single column, no tables/icons. Data comes from `typst compile --input data=<abs json>`.
#let d = json(sys.inputs.data)
#set page(paper: "a4", margin: (x: 1.8cm, y: 1.5cm))
#set text(font: ("Helvetica", "Arial", "Liberation Sans"), size: 10pt, hyphenate: false, ligatures: false)
#set par(justify: false, leading: 0.55em)
#show heading.where(level: 1): it => {
  v(0.5em)
  text(size: 11pt, weight: "bold", upper(it.body))
  line(length: 100%, stroke: 0.5pt)
}

#text(size: 18pt, weight: "bold", d.person.name) \
#d.contacts.join(" | ")

= #d.labels.summary
#d.summary

= #d.labels.experience
#for e in d.experiences [
  *#e.title*, #e.company (#e.start - #e.end)
  #for b in e.bullets [
    - #b
  ]
]

= #d.labels.skills
#d.skills.join(", ")

= #d.labels.education
#for e in d.education [
  #e.degree, #e.institution (#e.start - #e.end) \
]
