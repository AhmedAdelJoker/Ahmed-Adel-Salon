/**
 * The operational charts.
 *
 * Split from one 584-line module into one file per figure under ./charts/:
 * the barrel here keeps every consumer import unchanged. Every series is a
 * token (`var(--chart-N)`), so the palette follows the theme and the accent
 * without a single literal. Chart frames keep `dir="ltr"`: a time axis that
 * runs right-to-left reads backwards on a cash-flow curve, even on an Arabic
 * page.
 */
export { CashflowChart } from "./charts/CashflowChart";
export { MixDonut } from "./charts/MixDonut";
export { ServiceRanking, RankList } from "./charts/RankingCharts";
export { DemandByHour } from "./charts/DemandByHour";
