export function detectBroker(data: any[]): string {
  if (data.length === 0) return "Unknown";

  const headers = Object.keys(data[0]);
  const hasAll = (...cols: string[]) => cols.every((c) => headers.includes(c));
  const hasAny = (...cols: string[]) => cols.some((c) => headers.includes(c));

  if (
    hasAll("trade_date", "tradingsymbol", "trade_type") &&
    hasAny("order_execution_time", "trade_id")
  ) {
    return "Zerodha";
  }

  if (
    hasAll("transaction_type", "trade_date", "trade_time") &&
    hasAny("isin", "series")
  ) {
    return "Upstox";
  }

  if (
    hasAll("tradingsymbol", "symboltoken", "transactiontype") ||
    hasAll("tradingsymbol", "producttype", "fillprice")
  ) {
    return "Angel One";
  }

  if (
    hasAll("Stock Name", "Transaction Type", "Trade Date") &&
    hasAny("ISIN", "Segment")
  ) {
    return "Groww";
  }

  if (
    hasAll("orderSide", "tradedPrice", "tradeNumber") ||
    (hasAny("symbol", "orderNumber") && hasAll("productType", "qty"))
  ) {
    return "Fyers";
  }

  return "Unknown Broker";
}