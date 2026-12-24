/** Leitor de extratos OFX (SGML 1.x e XML 2.x). Funções puras: nada é enviado nem gravado. */

export type OfxEntry = {
  /** Identificador interno desta leitura (os bancos às vezes repetem o FITID). */
  id: string;
  date: string;
  /** Sempre positivo; o sentido está em `direction`. */
  amount: number;
  direction: "in" | "out";
  memo: string;
};

export type OfxStatement = {
  kind: "account" | "card";
  org: string;
  /** Só os 4 últimos dígitos, para o usuário reconhecer a conta. */
  accountEnd: string;
  start: string | null;
  end: string | null;
  balance: number | null;
  entries: OfxEntry[];
  /** Linhas descartadas por não terem data ou valor legível. */
  unreadable: number;
};

export const OFX_MAX_BYTES = 5 * 1024 * 1024;

const entities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function decodeText(value: string) {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/gi, (all, dec, hex, name) => {
      if (name) return entities[String(name).toLowerCase()] ?? all;
      const code = dec ? Number(dec) : parseInt(hex, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
    })
    .replace(/\s+/g, " ")
    .trim();
}

function tag(block: string, name: string) {
  const match = new RegExp(`<${name}>\\s*(<!\\[CDATA\\[[\\s\\S]*?\\]\\]>|[^<\\r\\n]*)`, "i").exec(
    block,
  );
  return match ? decodeText(match[1] ?? "") : "";
}

/** "20261205120000[-3:BRT]" -> "2026-12-05". Usa o dia informado pelo banco, sem converter fuso. */
export function parseOfxDate(value: string): string | null {
  const match = /^(\d{4})-?(\d{2})-?(\d{2})/.exec(value.trim());
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (year < 1990 || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${match[1]}-${match[2]}-${match[3]}`;
}

/** Aceita "-1234.56", "-1234,56", "1.234,56" e "1,234.56". */
export function parseOfxAmount(value: string): number | null {
  let text = value.replace(/[^\d.,+-]/g, "");
  if (!/\d/.test(text)) return null;
  const dot = text.lastIndexOf(".");
  const comma = text.lastIndexOf(",");
  if (dot >= 0 && comma >= 0) {
    const thousands = dot > comma ? /,/g : /\./g;
    text = text.replace(thousands, "");
  } else {
    const mark = dot >= 0 ? "." : ",";
    const parts = text.split(mark);
    if (parts.length > 2 || (mark === "," && parts[1]?.length === 3)) text = parts.join("");
  }
  const amount = Number(text.replace(",", "."));
  return Number.isFinite(amount) ? Math.round(amount * 100) / 100 : null;
}

/** Os bancos brasileiros alternam entre UTF-8 e Windows-1252, e nem sempre o cabeçalho é confiável. */
export function decodeOfx(bytes: ArrayBuffer | Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Linhas de saldo que alguns bancos misturam às movimentações. */
const balanceLine = /^(s\s?a\s?l\s?d\s?o)(\s|$)/i;

export function parseOfx(text: string): OfxStatement[] {
  const start = text.search(/<OFX>/i);
  if (start < 0) throw new Error("Este arquivo não parece ser um extrato OFX.");
  const body = text.slice(start);
  const org = tag(body, "ORG");
  const statements: OfxStatement[] = [];
  const blocks = /<(CCSTMTRS|STMTRS)>([\s\S]*?)(?=<\/\1>|<(?:CC)?STMTRS>|$)/gi;
  for (const [, type = "", block = ""] of body.matchAll(blocks)) {
    const entries: OfxEntry[] = [];
    let unreadable = 0;
    const rows = /<STMTTRN>([\s\S]*?)(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>|$)/gi;
    for (const [, row = ""] of block.matchAll(rows)) {
      const name = tag(row, "NAME");
      const note = tag(row, "MEMO");
      const memo =
        !name || note.toLowerCase().includes(name.toLowerCase())
          ? note
          : !note || name.toLowerCase().includes(note.toLowerCase())
            ? name
            : `${name} - ${note}`;
      if (balanceLine.test(memo)) continue;
      const date = parseOfxDate(tag(row, "DTPOSTED"));
      const amount = parseOfxAmount(tag(row, "TRNAMT"));
      if (!date || amount === null) {
        unreadable++;
        continue;
      }
      if (amount === 0) continue;
      const debit = amount < 0 || tag(row, "TRNTYPE").toUpperCase() === "DEBIT";
      entries.push({
        id: `${statements.length}-${entries.length}`,
        date,
        amount: Math.abs(amount),
        direction: debit ? "out" : "in",
        memo: memo || "Sem descrição",
      });
    }
    entries.sort((a, b) => a.date.localeCompare(b.date));
    const balance = /<LEDGERBAL>[\s\S]*?<BALAMT>([^<\r\n]*)/i.exec(block);
    statements.push({
      kind: type.toUpperCase() === "CCSTMTRS" ? "card" : "account",
      org,
      accountEnd: tag(block, "ACCTID").replace(/\D/g, "").slice(-4),
      start: parseOfxDate(tag(block, "DTSTART")),
      end: parseOfxDate(tag(block, "DTEND")),
      balance: balance ? parseOfxAmount(balance[1] ?? "") : null,
      entries,
      unreadable,
    });
  }
  if (!statements.some((s) => s.entries.length || s.unreadable))
    throw new Error("Não encontrei movimentações neste arquivo.");
  return statements.filter((s) => s.entries.length || s.unreadable);
}
