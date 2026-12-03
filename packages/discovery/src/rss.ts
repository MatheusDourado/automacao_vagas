const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

// Um passo só: CDATA vira texto literal e entidades fora dele são decodificadas (sem decodificar duas vezes).
const TEXT = /<!\[CDATA\[([\s\S]*?)\]\]>|&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi;

function decode(raw: string): string {
  return raw.replace(TEXT, (match, cdata: string | undefined, entity: string | undefined) => {
    if (cdata !== undefined) return cdata;
    if (entity === undefined) return match;
    if (!entity.startsWith("#")) return ENTITIES[entity.toLowerCase()] ?? match;
    const code =
      entity[1]?.toLowerCase() === "x" ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

const OPEN_TAG = /<([A-Za-z][\w:.-]*)(?:\s[^<>]*)?>/y;

/** Filhos de texto de um item; busca por indexOf, sem regex preguiçosa sobre o corpo inteiro. */
function parseFields(body: string): Record<string, string> {
  const item: Record<string, string> = {};
  let pos = body.indexOf("<");
  while (pos >= 0) {
    OPEN_TAG.lastIndex = pos;
    const open = OPEN_TAG.exec(body);
    const tag = open?.[1];
    if (!open || !tag || open[0].endsWith("/>")) {
      pos = body.indexOf("<", pos + 1);
      continue;
    }
    const start = pos + open[0].length;
    const end = body.indexOf(`</${tag}>`, start);
    if (end < 0) break; // item malformado: parar evita varredura quadrática; campos já lidos ficam

    const text = decode(body.slice(start, end)).trim();
    if (text !== "" && !(tag in item)) item[tag] = text;
    pos = body.indexOf("<", end + tag.length + 3);
  }
  return item;
}

/**
 * Parser mínimo de RSS 2.0: cada `<item>` vira { tag: texto }, só com elementos filhos de texto.
 * Tempo linear no tamanho do feed (indexOf); `<item>` sem `</item>` encerra a leitura, e tag
 * filha sem fechamento encerra o item (campos seguintes desse item são perdidos).
 * shortcut: tag repetida (ex.: várias <category>) mantém só a primeira; elementos vazios/auto-fechados
 * são omitidos; namespaces ficam no nome (dc:creator). Trocar por parser XML se um feed precisar disso.
 */
export function parseRssItems(xml: string): Array<Record<string, string>> {
  const items: Array<Record<string, string>> = [];
  let pos = xml.indexOf("<item");
  while (pos >= 0) {
    const bodyStart = xml.indexOf(">", pos) + 1;
    // "<itemX" (outra tag) ou sem ">" não é item
    if (bodyStart === 0) break;
    if (!/[\s>]/.test(xml.charAt(pos + 5))) {
      pos = xml.indexOf("<item", pos + 5);
      continue;
    }
    const end = xml.indexOf("</item>", bodyStart);
    if (end < 0) break;
    items.push(parseFields(xml.slice(bodyStart, end)));
    pos = xml.indexOf("<item", end + 7);
  }
  return items;
}
