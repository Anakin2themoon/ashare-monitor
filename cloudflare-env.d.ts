declare namespace Cloudflare {
  interface Env {
    MARKET_GOVERNOR?: DurableObjectNamespace;
    LONGBRIDGE_INGEST_KEY?:string;
    BINANCE_INGEST_KEY?:string;
    VENUES_INGEST_KEY?:string;
    PAPER_CONTROL_KEY?:string;
    US_CASH_PROVIDER?:string;
    ALPACA_API_KEY?:string;
    ALPACA_API_SECRET?:string;
    ALPACA_DAY_FEED?:string;
    ALPACA_NIGHT_FEED?:string;
    DB?: D1Database;
    BUCKET?: R2Bucket;
  }
}
