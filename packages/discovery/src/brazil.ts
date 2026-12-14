const UF =
  /(?:^|[\s,\-–/(])(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)(?![\p{L}\p{N}])/u;
const CITIES = new Set(
  `sao paulo,rio de janeiro,belo horizonte,brasilia,curitiba,porto alegre,florianopolis,campinas,recife,salvador,fortaleza,goiania,manaus,belem,vitoria,joinville,blumenau,uberlandia,ribeirao preto,sao jose dos campos,santos,osasco,barueri,niteroi,natal,maceio,joao pessoa,londrina,maringa,sorocaba,campo grande,cuiaba,teresina,sao luis,aracaju,porto velho`.split(
    ",",
  ),
);
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

// UF codes that are also US state codes ("Boston, MA") count only with another Brazilian signal.
const AMBIGUOUS_UF = new Set(["AL", "MA", "MT", "MS", "PA", "SC"]);

/** Local no Brasil: "Brasil/Brazil", sigla de UF (maiúscula) ou cidade conhecida. Vazio = false. */
export function isBrazilLocation(location: string | undefined): boolean {
  if (!location) return false;
  const f = fold(location);
  return (
    /\bbra[sz]il\b/.test(f) ||
    (UF.test(location) && !AMBIGUOUS_UF.has(UF.exec(location)?.[1] ?? "")) ||
    f.split(/[,|/\-–·()]/).some((p) => CITIES.has(p.trim()))
  );
}
