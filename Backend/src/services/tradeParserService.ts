import { z } from "zod";
import Papa from "papaparse";
import { detectBroker } from "./brokerDetectorService";
// ─── Schema 

const TradeSchema = z.object({
  symbol: z.string().min(1),
  side: z.enum(["BUY", "SELL"]),
  quantity: z.number().positive(),
  price: z.number().positive(),
  totalAmount: z.number(),
  currency: z.string().length(3),
  executedAt: z.string().datetime(),
  broker: z.string().min(1),
  rawData: z.record(z.string(), z.unknown()),
});

type Trade = z.infer<typeof TradeSchema>;

// ─── Result Types

interface TradeError {
  row: number;
  reason: string;
}

interface ParseResult {
  broker: string;
  summary: { total: number; valid: number; skipped: number };
  trades: Trade[];
  errors: TradeError[];
}

// ─── Shared Helpers 

function normalizeHeaders(row: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(row).map(([k, v]) => [k.trim().replace(/\r/g, ""), v])
  );
}


function parseNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === "") return null;
  const n = Number(String(val).replace(/,/g, "").trim());
  return isNaN(n) ? null : n;
}


function parseDate(val: unknown): string | null {
  if (!val || String(val).trim() === "") return null;
  const s = String(val).trim();


  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) {
    const d = new Date(s);
    return isNaN(d.getTime()) ? null : d.toISOString();
  }


  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d = new Date(`${s}T00:00:00.000Z`);
    return isNaN(d.getTime()) ? null : d.toISOString();
  }


  const dmy = s.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
  if (dmy) {
    const d = new Date(`${dmy[3]}-${dmy[2]}-${dmy[1]}T00:00:00.000Z`);
    return isNaN(d.getTime()) ? null : d.toISOString();
  }

  return null;
}


function parseSide(val: unknown): "BUY" | "SELL" | null {
  if (!val) return null;
  const s = String(val).trim().toUpperCase();
  if (s === "BUY" || s === "B") return "BUY";
  if (s === "SELL" || s === "S") return "SELL";
  return null;
}

function validateTrade(candidate: unknown): Trade {
  return TradeSchema.parse(candidate);
}

function formatZodError(err: z.ZodError): string {
  return err.issues.map((e: z.ZodIssue) => `${e.path.join(".")}: ${e.message}`).join("; ");
}

// ─── Per-Broker Parsers 


function parseZerodhaRow(
  raw: Record<string, unknown>,
  rowIndex: number,
  errors: TradeError[]
): Trade | null {
  const r = normalizeHeaders(raw);

  const executedAt =
    parseDate(r["order_execution_time"]) ?? parseDate(r["trade_date"]);
  if (!executedAt) {
    errors.push({
      row: rowIndex,
      reason: `Invalid date: '${r["order_execution_time"] ?? r["trade_date"]}'`,
    });
    return null;
  }

  const side = parseSide(r["trade_type"]);
  if (!side) {
    errors.push({ row: rowIndex, reason: `Invalid trade_type: '${r["trade_type"]}'` });
    return null;
  }

  const quantity = parseNumber(r["quantity"]);
  if (quantity === null) {
    errors.push({ row: rowIndex, reason: `Invalid quantity: '${r["quantity"]}'` });
    return null;
  }
  if (quantity <= 0) {
    errors.push({ row: rowIndex, reason: `Quantity must be positive, got ${quantity}` });
    return null;
  }

  const price = parseNumber(r["price"]);
  if (price === null || price <= 0) {
    errors.push({ row: rowIndex, reason: `Invalid price: '${r["price"]}'` });
    return null;
  }

  const symbol = String(r["tradingsymbol"] ?? "").trim();
  if (!symbol) {
    errors.push({ row: rowIndex, reason: "Missing tradingsymbol" });
    return null;
  }

  const candidate = {
    symbol,
    side,
    quantity,
    price,
    totalAmount: side === "SELL" ? -(quantity * price) : quantity * price,
    currency: "INR",
    executedAt,
    broker: "zerodha",
    rawData: r,
  };

  try {
    return validateTrade(candidate);
  } catch (e) {
    if (e instanceof z.ZodError) {
      errors.push({ row: rowIndex, reason: formatZodError(e) });
    }
    return null;
  }
}


function parseUpstoxRow(
  raw: Record<string, unknown>,
  rowIndex: number,
  errors: TradeError[]
): Trade | null {
  const r = normalizeHeaders(raw);

  const dateStr = String(r["trade_date"] ?? "").trim();
  const timeStr = String(r["trade_time"] ?? "00:00:00").trim();
  const executedAt = parseDate(`${dateStr}T${timeStr}`);
  if (!executedAt) {
    errors.push({ row: rowIndex, reason: `Invalid date: '${dateStr}'` });
    return null;
  }

  const side = parseSide(r["transaction_type"]);
  if (!side) {
    errors.push({
      row: rowIndex,
      reason: `Invalid transaction_type: '${r["transaction_type"]}'`,
    });
    return null;
  }

  const quantity = parseNumber(r["quantity"]);
  if (quantity === null) {
    errors.push({ row: rowIndex, reason: `Invalid quantity: '${r["quantity"]}'` });
    return null;
  }
  if (quantity <= 0) {
    errors.push({ row: rowIndex, reason: `Quantity must be positive, got ${quantity}` });
    return null;
  }

  const price = parseNumber(r["price"]);
  if (price === null || price <= 0) {
    errors.push({ row: rowIndex, reason: `Invalid price: '${r["price"]}'` });
    return null;
  }

  const symbol = String(r["symbol"] ?? "").trim();
  if (!symbol) {
    errors.push({ row: rowIndex, reason: "Missing symbol" });
    return null;
  }

  const candidate = {
    symbol,
    side,
    quantity,
    price,
    totalAmount: side === "SELL" ? -(quantity * price) : quantity * price,
    currency: "INR",
    executedAt,
    broker: "upstox",
    rawData: r,
  };

  try {
    return validateTrade(candidate);
  } catch (e) {
    if (e instanceof z.ZodError) {
      errors.push({ row: rowIndex, reason: formatZodError(e) });
    }
    return null;
  }
}


function parseAngelOneRow(
  raw: Record<string, unknown>,
  rowIndex: number,
  errors: TradeError[]
): Trade | null {
  const r = normalizeHeaders(raw);

  const executedAt = parseDate(r["exchtime"] ?? r["updatetime"] ?? r["orderid"]);
  if (!executedAt) {
    errors.push({ row: rowIndex, reason: `Invalid date: '${r["exchtime"]}'` });
    return null;
  }

  const side = parseSide(r["transactiontype"]);
  if (!side) {
    errors.push({
      row: rowIndex,
      reason: `Invalid transactiontype: '${r["transactiontype"]}'`,
    });
    return null;
  }

  const quantity = parseNumber(r["fillsize"] ?? r["quantity"]);
  if (quantity === null) {
    errors.push({ row: rowIndex, reason: `Invalid fillsize: '${r["fillsize"]}'` });
    return null;
  }
  if (quantity <= 0) {
    errors.push({ row: rowIndex, reason: `Quantity must be positive, got ${quantity}` });
    return null;
  }

  const price = parseNumber(r["fillprice"] ?? r["price"]);
  if (price === null || price <= 0) {
    errors.push({ row: rowIndex, reason: `Invalid fillprice: '${r["fillprice"]}'` });
    return null;
  }

  const symbol = String(r["tradingsymbol"] ?? "").trim();
  if (!symbol) {
    errors.push({ row: rowIndex, reason: "Missing tradingsymbol" });
    return null;
  }

  const candidate = {
    symbol,
    side,
    quantity,
    price,
    totalAmount: side === "SELL" ? -(quantity * price) : quantity * price,
    currency: "INR",
    executedAt,
    broker: "angel_one",
    rawData: r,
  };

  try {
    return validateTrade(candidate);
  } catch (e) {
    if (e instanceof z.ZodError) {
      errors.push({ row: rowIndex, reason: formatZodError(e) });
    }
    return null;
  }
}


function parseGrowwRow(
  raw: Record<string, unknown>,
  rowIndex: number,
  errors: TradeError[]
): Trade | null {
  const r = normalizeHeaders(raw);

  const executedAt = parseDate(r["Trade Date"]);
  if (!executedAt) {
    errors.push({ row: rowIndex, reason: `Invalid date: '${r["Trade Date"]}'` });
    return null;
  }

  const side = parseSide(r["Transaction Type"]);
  if (!side) {
    errors.push({
      row: rowIndex,
      reason: `Invalid Transaction Type: '${r["Transaction Type"]}'`,
    });
    return null;
  }

  const quantity = parseNumber(r["Quantity"]);
  if (quantity === null) {
    errors.push({ row: rowIndex, reason: `Invalid Quantity: '${r["Quantity"]}'` });
    return null;
  }
  if (quantity <= 0) {
    errors.push({ row: rowIndex, reason: `Quantity must be positive, got ${quantity}` });
    return null;
  }

  const price = parseNumber(r["Price"]);
  if (price === null || price <= 0) {
    errors.push({ row: rowIndex, reason: `Invalid Price: '${r["Price"]}'` });
    return null;
  }

  const symbol = String(r["Stock Name"] ?? "").trim();
  if (!symbol) {
    errors.push({ row: rowIndex, reason: "Missing Stock Name" });
    return null;
  }

  const candidate = {
    symbol,
    side,
    quantity,
    price,
    totalAmount: side === "SELL" ? -(quantity * price) : quantity * price,
    currency: "INR",
    executedAt,
    broker: "groww",
    rawData: r,
  };

  try {
    return validateTrade(candidate);
  } catch (e) {
    if (e instanceof z.ZodError) {
      errors.push({ row: rowIndex, reason: formatZodError(e) });
    }
    return null;
  }
}

function parseFyersRow(
  raw: Record<string, unknown>,
  rowIndex: number,
  errors: TradeError[]
): Trade | null {
  const r = normalizeHeaders(raw);

  const executedAt = parseDate(r["orderDateTime"]);
  if (!executedAt) {
    errors.push({ row: rowIndex, reason: `Invalid date: '${r["orderDateTime"]}'` });
    return null;
  }

  const side = parseSide(r["orderSide"]);
  if (!side) {
    errors.push({ row: rowIndex, reason: `Invalid orderSide: '${r["orderSide"]}'` });
    return null;
  }

  const quantity = parseNumber(r["qty"]);
  if (quantity === null) {
    errors.push({ row: rowIndex, reason: `Invalid qty: '${r["qty"]}'` });
    return null;
  }
  if (quantity <= 0) {
    errors.push({ row: rowIndex, reason: `Quantity must be positive, got ${quantity}` });
    return null;
  }

  const price = parseNumber(r["tradedPrice"]);
  if (price === null || price <= 0) {
    errors.push({ row: rowIndex, reason: `Invalid tradedPrice: '${r["tradedPrice"]}'` });
    return null;
  }

  const rawSymbol = String(r["symbol"] ?? "").trim();
  const symbol = rawSymbol.includes(":") ? rawSymbol.split(":")[1] : rawSymbol;
  if (!symbol) {
    errors.push({ row: rowIndex, reason: "Missing symbol" });
    return null;
  }

  const candidate = {
    symbol,
    side,
    quantity,
    price,
    totalAmount: side === "SELL" ? -(quantity * price) : quantity * price,
    currency: "INR",
    executedAt,
    broker: "fyers",
    rawData: r,
  };

  try {
    return validateTrade(candidate);
  } catch (e) {
    if (e instanceof z.ZodError) {
      errors.push({ row: rowIndex, reason: formatZodError(e) });
    }
    return null;
  }
}

// ─── Broker Row Parser Map

type RowParser = (
  raw: Record<string, unknown>,
  rowIndex: number,
  errors: TradeError[]
) => Trade | null;

const BROKER_PARSERS: Record<string, RowParser> = {
  zerodha: parseZerodhaRow,
  upstox: parseUpstoxRow,
  angel_one: parseAngelOneRow,
  groww: parseGrowwRow,
  fyers: parseFyersRow,
};



export function parseCSV(csvText: string): ParseResult {
  const parsed = Papa.parse<Record<string, unknown>>(csvText, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim().replace(/\r/g, ""),
  });

  const rows = parsed.data;

  if (rows.length === 0) {
    return {
      broker: "unknown",
      summary: { total: 0, valid: 0, skipped: 0 },
      trades: [],
      errors: [{ row: 0, reason: "CSV is empty or has no data rows" }],
    };
  }

  const broker = detectBroker(rows);

  if (broker === "Unknown Broker") {
    return {
      broker: "unknown",
      summary: { total: rows.length, valid: 0, skipped: rows.length },
      trades: [],
      errors: [{ row: 0, reason: "Could not detect broker from CSV headers" }],
    };
  }

  const brokerKey = broker.toLowerCase().replace(" ", "_"); 
  const rowParser = BROKER_PARSERS[brokerKey];

  if (!rowParser) {
    return {
      broker: brokerKey,
      summary: { total: rows.length, valid: 0, skipped: rows.length },
      trades: [],
      errors: [{ row: 0, reason: `No parser implemented for broker: ${broker}` }],
    };
  }

  const trades: Trade[] = [];
  const errors: TradeError[] = [];

  rows.forEach((row, i) => {
    const rowNumber = i + 2; 
    const trade = rowParser(row, rowNumber, errors);
    if (trade) trades.push(trade);
  });

  return {
    broker: brokerKey,
    summary: {
      total: rows.length,
      valid: trades.length,
      skipped: rows.length - trades.length,
    },
    trades,
    errors,
  };
}