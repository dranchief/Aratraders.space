//+------------------------------------------------------------------+
//|                                          AhraxhyQuantAI_MT5.mq5  |
//|                  AHRAXHY QUANT AI — Institutional Forex MT5 EA   |
//|    Multi-Pair FX + XAUUSD Gold Scalper · MT5 Strategy Tester OK  |
//+------------------------------------------------------------------+
#property copyright "AHRAXHY QUANT AI"
#property version   "2.00"
#property strict

#include <Trade\Trade.mqh>
#include <Trade\PositionInfo.mqh>

CTrade        g_trade;
CPositionInfo g_pos;

//--- Connection to AHRAXHY QUANT AI Central Backend
input string   InpBackendUrl           = "https://aratraders.space";    // Add to Tools -> Options -> Expert Advisors -> Allow WebRequest
input string   InpBridgeToken          = "";                            // Set AHRAXHY_EA_BRIDGE_SECRET
input bool     InpUseCentralAISignals  = true;                          // Poll central AI Quant Brain & Unified Risk Engine
input bool     InpAllowLocalConfirm    = true;                          // Require local MQL5 technical & spread confirmation
input int      InpHeartbeatSec         = 30;                            // Heartbeat interval (seconds)

//--- Mandatory Independent Risk Controls (AI Can NEVER Bypass)
input double   InpRiskPerTradePct      = 0.50;   // Conservative Equity Risk % per trade
input double   InpMaxDailyLossPct      = 3.00;   // Daily Loss Circuit Breaker (%)
input double   InpMaxDrawdownPct       = 8.00;   // Max Portfolio Drawdown Kill-Switch (%)
input int      InpMaxOpenPositions     = 3;      // Max concurrent positions on this symbol
input double   InpMaxSpreadPoints      = 30.0;   // Spread protection in points (Gold Raw <= 30 pts)
input ulong    InpMaxSlippagePoints    = 15;     // Maximum allowed deviation in points
input bool     InpLiveExecutionEnabled = false;  // SAFETY: Keep FALSE until validated on Demo & MT5 Strategy Tester

//--- Multi-Timeframe Strategy Parameters (FX + Gold + Silver)
input ENUM_TIMEFRAMES InpSignalTF      = PERIOD_M15;
input ENUM_TIMEFRAMES InpTrendTF       = PERIOD_H1;
input int      InpFastEmaPeriod        = 20;
input int      InpSlowEmaPeriod        = 50;
input int      InpTrendEmaPeriod       = 200;
input int      InpRsiPeriod            = 14;
input int      InpAtrPeriod            = 14;
input double   InpStopLossAtrMult      = 1.60;   // Hard Stop Loss = ATR * Multiplier
input double   InpTakeProfitAtrMult    = 3.20;   // Take Profit = ATR * Multiplier (1:2 R:R)
input double   InpBreakEvenAtrMult     = 1.20;   // Lock Break-Even after +1.2x ATR
input double   InpTrailStartAtrMult    = 1.60;   // Start ATR Trailing Stop
input double   InpTrailStepAtrMult     = 0.80;   // Trailing Stop Distance in ATR
input bool     InpPartialCloseAtTP1    = true;   // Close 50% at TP1 & move SL to Break-Even
input int      InpSessionStartHour     = 7;      // Broker Server Hour (London Open)
input int      InpSessionEndHour       = 20;     // Broker Server Hour (NY Close)
input bool     InpBlockNewsRollover    = true;   // Block low-liquidity rollover (22:00-01:00)
input ulong    InpMagicNumber          = 202605; // Unique MT5 EA Magic Number

//--- Indicator Handles & Runtime State
int      h_emaFast          = INVALID_HANDLE;
int      h_emaSlow          = INVALID_HANDLE;
int      h_emaTrend         = INVALID_HANDLE;
int      h_rsi              = INVALID_HANDLE;
int      h_atr              = INVALID_HANDLE;

double   g_peakEquity       = 0.0;
double   g_dailyStartEquity = 0.0;
int      g_lastDayOfYear    = -1;
datetime g_lastBarTime      = 0;
datetime g_lastHeartbeat    = 0;
bool     g_killSwitchActive = false;
string   g_killSwitchReason = "";

//+------------------------------------------------------------------+
//| Expert initialization function                                   |
//+------------------------------------------------------------------+
int OnInit()
{
   if(InpRiskPerTradePct <= 0.0 || InpRiskPerTradePct > 5.0)
   {
      Print("[AHRAXHY MT5] RiskPerTradePct must be between 0.05 and 5.0.");
      return(INIT_PARAMETERS_INCORRECT);
   }

   h_emaFast  = iMA(_Symbol, InpSignalTF, InpFastEmaPeriod, 0, MODE_EMA, PRICE_CLOSE);
   h_emaSlow  = iMA(_Symbol, InpSignalTF, InpSlowEmaPeriod, 0, MODE_EMA, PRICE_CLOSE);
   h_emaTrend = iMA(_Symbol, InpTrendTF,  InpTrendEmaPeriod, 0, MODE_EMA, PRICE_CLOSE);
   h_rsi      = iRSI(_Symbol, InpSignalTF, InpRsiPeriod, PRICE_CLOSE);
   h_atr      = iATR(_Symbol, InpSignalTF, InpAtrPeriod);

   if(h_emaFast == INVALID_HANDLE || h_emaSlow == INVALID_HANDLE ||
      h_emaTrend == INVALID_HANDLE || h_rsi == INVALID_HANDLE || h_atr == INVALID_HANDLE)
   {
      Print("[AHRAXHY MT5] Failed to create native indicator handles.");
      return(INIT_FAILED);
   }

   g_trade.SetExpertMagicNumber(InpMagicNumber);
   g_trade.SetDeviationInPoints(InpMaxSlippagePoints);
   g_trade.SetTypeFillingBySymbol(_Symbol);

   MqlDateTime dt;
   TimeCurrent(dt);
   g_lastDayOfYear    = dt.day_of_year;
   g_peakEquity       = AccountInfoDouble(ACCOUNT_EQUITY);
   g_dailyStartEquity = g_peakEquity;

   Print("[AHRAXHY QUANT AI MT5] Initialized on ", _Symbol,
         " | Risk: ", DoubleToString(InpRiskPerTradePct, 2),
         "% | Hard SL Mandatory | Zero Martingale");

   if(InpUseCentralAISignals && !MQLInfoInteger(MQL_TESTER) && StringLen(InpBackendUrl) > 8)
      SendHeartbeat();

   return(INIT_SUCCEEDED);
}

//+------------------------------------------------------------------+
//| Expert deinitialization function                                 |
//+------------------------------------------------------------------+
void OnDeinit(const int reason)
{
   if(h_emaFast  != INVALID_HANDLE) IndicatorRelease(h_emaFast);
   if(h_emaSlow  != INVALID_HANDLE) IndicatorRelease(h_emaSlow);
   if(h_emaTrend != INVALID_HANDLE) IndicatorRelease(h_emaTrend);
   if(h_rsi      != INVALID_HANDLE) IndicatorRelease(h_rsi);
   if(h_atr      != INVALID_HANDLE) IndicatorRelease(h_atr);
}

//+------------------------------------------------------------------+
//| Helper: Copy single buffer value                                 |
//+------------------------------------------------------------------+
bool GetBufVal(int handle, int shift, double &val)
{
   double buf[];
   ArraySetAsSeries(buf, true);
   if(CopyBuffer(handle, 0, shift, 1, buf) != 1) return false;
   val = buf[0];
   return true;
}

//+------------------------------------------------------------------+
//| Risk Circuit Breakers                                            |
//+------------------------------------------------------------------+
bool CheckRiskCircuitBreakers()
{
   double eq = AccountInfoDouble(ACCOUNT_EQUITY);
   if(eq > g_peakEquity) g_peakEquity = eq;

   MqlDateTime dt;
   TimeCurrent(dt);
   if(dt.day_of_year != g_lastDayOfYear)
   {
      g_dailyStartEquity = eq;
      g_lastDayOfYear    = dt.day_of_year;
      if(g_killSwitchReason == "DAILY_LOSS_LIMIT")
      {
         g_killSwitchActive = false;
         g_killSwitchReason = "";
      }
   }

   double dailyLossPct = (g_dailyStartEquity > 0.0)
                         ? ((g_dailyStartEquity - eq) / g_dailyStartEquity) * 100.0
                         : 0.0;
   if(dailyLossPct >= InpMaxDailyLossPct)
   {
      g_killSwitchActive = true;
      g_killSwitchReason = "DAILY_LOSS_LIMIT";
      return false;
   }

   double ddPct = (g_peakEquity > 0.0)
                  ? ((g_peakEquity - eq) / g_peakEquity) * 100.0
                  : 0.0;
   if(ddPct >= InpMaxDrawdownPct)
   {
      g_killSwitchActive = true;
      g_killSwitchReason = "MAX_DRAWDOWN_KILLSWITCH";
      return false;
   }

   return !g_killSwitchActive;
}

bool IsSessionAndSpreadValid()
{
   long spreadPts = SymbolInfoInteger(_Symbol, SYMBOL_SPREAD);
   if((double)spreadPts > InpMaxSpreadPoints) return false;

   MqlDateTime dt;
   TimeCurrent(dt);
   if(InpBlockNewsRollover && (dt.hour >= 22 || dt.hour < 1)) return false;
   if(dt.hour < InpSessionStartHour || dt.hour > InpSessionEndHour) return false;
   return true;
}

int CountOpenEaPositions()
{
   int count = 0;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      if(g_pos.SelectByIndex(i))
      {
         if(g_pos.Symbol() == _Symbol && g_pos.Magic() == InpMagicNumber)
            count++;
      }
   }
   return count;
}

double CalculateEquityRiskLots(double stopDistancePrice)
{
   if(stopDistancePrice <= 0.0) return 0.0;

   double eq        = AccountInfoDouble(ACCOUNT_EQUITY);
   double riskUsd   = eq * (InpRiskPerTradePct / 100.0);
   double tickValue = SymbolInfoDouble(_Symbol, SYMBOL_TRADE_TICK_VALUE);
   double tickSize  = SymbolInfoDouble(_Symbol, SYMBOL_TRADE_TICK_SIZE);
   double minLot    = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN);
   double maxLot    = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MAX);
   double lotStep   = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_STEP);

   if(tickValue <= 0.0 || tickSize <= 0.0 || lotStep <= 0.0) return minLot;

   double ticksInStop = stopDistancePrice / tickSize;
   double rawLots     = riskUsd / (ticksInStop * tickValue);
   double stepped     = MathFloor(rawLots / lotStep) * lotStep;

   if(stepped < minLot) stepped = minLot;
   if(stepped > maxLot) stepped = maxLot;
   return NormalizeDouble(stepped, 2);
}

//+------------------------------------------------------------------+
//| Position Management: Partial TP1 + Break-Even + ATR Trailing     |
//+------------------------------------------------------------------+
void ManageOpenPositions(double atrVal)
{
   if(atrVal <= 0.0) return;

   double bid     = SymbolInfoDouble(_Symbol, SYMBOL_BID);
   double ask     = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
   double minLot  = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN);
   double lotStep = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_STEP);
   int    digits  = (int)SymbolInfoInteger(_Symbol, SYMBOL_DIGITS);

   for(int i = PositionsTotal() - 1; i >= 0; i--)
   {
      if(!g_pos.SelectByIndex(i)) continue;
      if(g_pos.Symbol() != _Symbol || g_pos.Magic() != InpMagicNumber) continue;

      ulong  ticket    = g_pos.Ticket();
      double openPrice = g_pos.PriceOpen();
      double sl        = g_pos.StopLoss();
      double tp        = g_pos.TakeProfit();
      double vol       = g_pos.Volume();

      if(g_pos.PositionType() == POSITION_TYPE_BUY)
      {
         double profitDist = bid - openPrice;

         if(InpPartialCloseAtTP1 && profitDist >= atrVal * InpBreakEvenAtrMult && sl < openPrice)
         {
            double halfVol = MathFloor((vol * 0.5) / lotStep) * lotStep;
            if(halfVol >= minLot && (vol - halfVol) >= minLot)
               g_trade.PositionClosePartial(ticket, NormalizeDouble(halfVol, 2));
         }

         if(profitDist >= atrVal * InpBreakEvenAtrMult && sl < openPrice)
         {
            double beSL = NormalizeDouble(openPrice + 2 * _Point, digits);
            if(g_trade.PositionModify(ticket, beSL, tp)) sl = beSL;
         }

         if(profitDist >= atrVal * InpTrailStartAtrMult)
         {
            double newSL = NormalizeDouble(bid - atrVal * InpTrailStepAtrMult, digits);
            if(newSL > sl + 2 * _Point)
               g_trade.PositionModify(ticket, newSL, tp);
         }
      }
      else if(g_pos.PositionType() == POSITION_TYPE_SELL)
      {
         double profitDist = openPrice - ask;

         if(InpPartialCloseAtTP1 && profitDist >= atrVal * InpBreakEvenAtrMult && (sl > openPrice || sl == 0.0))
         {
            double halfVol = MathFloor((vol * 0.5) / lotStep) * lotStep;
            if(halfVol >= minLot && (vol - halfVol) >= minLot)
               g_trade.PositionClosePartial(ticket, NormalizeDouble(halfVol, 2));
         }

         if(profitDist >= atrVal * InpBreakEvenAtrMult && (sl > openPrice || sl == 0.0))
         {
            double beSL = NormalizeDouble(openPrice - 2 * _Point, digits);
            if(g_trade.PositionModify(ticket, beSL, tp)) sl = beSL;
         }

         if(profitDist >= atrVal * InpTrailStartAtrMult)
         {
            double newSL = NormalizeDouble(ask + atrVal * InpTrailStepAtrMult, digits);
            if(newSL < sl - 2 * _Point || sl == 0.0)
               g_trade.PositionModify(ticket, newSL, tp);
         }
      }
   }
}

//+------------------------------------------------------------------+
//| Local Multi-Timeframe Quantitative Confirmation                  |
//+------------------------------------------------------------------+
int EvaluateLocalQuantSignal(double &outAtr)
{
   double emaFast1=0, emaSlow1=0, emaFast2=0, emaSlow2=0, htfTrend=0, rsi1=0;
   if(!GetBufVal(h_emaFast,  1, emaFast1)) return 0;
   if(!GetBufVal(h_emaSlow,  1, emaSlow1)) return 0;
   if(!GetBufVal(h_emaFast,  2, emaFast2)) return 0;
   if(!GetBufVal(h_emaSlow,  2, emaSlow2)) return 0;
   if(!GetBufVal(h_emaTrend, 1, htfTrend)) return 0;
   if(!GetBufVal(h_rsi,      1, rsi1))     return 0;
   if(!GetBufVal(h_atr,      1, outAtr))   return 0;
   if(outAtr <= 0.0) return 0;

   double close1   = iClose(_Symbol, InpSignalTF, 1);
   double htfClose = iClose(_Symbol, InpTrendTF,  1);
   double spreadPrice = (double)SymbolInfoInteger(_Symbol, SYMBOL_SPREAD) * _Point;
   if(spreadPrice > outAtr * 0.25) return 0;

   bool bullTrend = (htfClose > htfTrend) && (emaFast1 > emaSlow1);
   bool bearTrend = (htfClose < htfTrend) && (emaFast1 < emaSlow1);
   bool bullTrig  = (emaFast2 <= emaSlow2 && emaFast1 > emaSlow1) || (close1 > emaFast1 && rsi1 >= 52.0 && rsi1 <= 68.0);
   bool bearTrig  = (emaFast2 >= emaSlow2 && emaFast1 < emaSlow1) || (close1 < emaFast1 && rsi1 <= 48.0 && rsi1 >= 32.0);

   if(bullTrend && bullTrig) return 1;
   if(bearTrend && bearTrig) return -1;
   return 0;
}

//+------------------------------------------------------------------+
//| Secure Backend Bridge (Heartbeat + Signal Polling)               |
//+------------------------------------------------------------------+
void SendHeartbeat()
{
   string url     = InpBackendUrl + "/api/quant/ea/heartbeat";
   string headers = "Content-Type: application/json\r\nX-EA-Bridge-Key: " + InpBridgeToken + "\r\n";
   string body    = StringFormat(
      "{\"platform\":\"MT5\",\"account\":\"%I64d\",\"broker\":\"%s\",\"symbol\":\"%s\",\"equity\":%.2f,\"balance\":%.2f,\"openPositions\":%d,\"spreadPoints\":%I64d,\"killSwitch\":%s}",
      AccountInfoInteger(ACCOUNT_LOGIN), AccountInfoString(ACCOUNT_COMPANY), _Symbol,
      AccountInfoDouble(ACCOUNT_EQUITY), AccountInfoDouble(ACCOUNT_BALANCE),
      CountOpenEaPositions(), SymbolInfoInteger(_Symbol, SYMBOL_SPREAD),
      (g_killSwitchActive ? "true" : "false")
   );

   char post[], result[];
   string resHeaders;
   StringToCharArray(body, post, 0, StringLen(body));
   int code = WebRequest("POST", url, headers, 5000, post, result, resHeaders);
   if(code == 200)
   {
      g_lastHeartbeat = TimeCurrent();
      string resp = CharArrayToString(result);
      if(StringFind(resp, "\"killSwitch\":true") >= 0) g_killSwitchActive = true;
   }
}

void SendExecutionReport(string action, ulong ticket, double fillPrice, double sl, double tp, double lots)
{
   if(StringLen(InpBackendUrl) < 10 || MQLInfoInteger(MQL_TESTER)) return;
   string url     = InpBackendUrl + "/api/quant/ea/execution-report";
   string headers = "Content-Type: application/json\r\nX-EA-Bridge-Key: " + InpBridgeToken + "\r\n";
   string body    = StringFormat(
      "{\"platform\":\"MT5\",\"account\":\"%I64d\",\"ticket\":\"%I64u\",\"symbol\":\"%s\",\"action\":\"%s\",\"fillPrice\":%.5f,\"stopLoss\":%.5f,\"takeProfit\":%.5f,\"lots\":%.2f}",
      AccountInfoInteger(ACCOUNT_LOGIN), ticket, _Symbol, action, fillPrice, sl, tp, lots
   );
   char post[], result[];
   string resHeaders;
   StringToCharArray(body, post, 0, StringLen(body));
   WebRequest("POST", url, headers, 5000, post, result, resHeaders);
}

int PollCentralAISignal()
{
   if(!InpUseCentralAISignals || MQLInfoInteger(MQL_TESTER) || StringLen(InpBackendUrl) < 10) return 0;

   string url     = InpBackendUrl + "/api/quant/ea/signal";
   string headers = "Content-Type: application/json\r\nX-EA-Bridge-Key: " + InpBridgeToken + "\r\n";
   string body    = StringFormat(
      "{\"platform\":\"MT5\",\"symbol\":\"%s\",\"bid\":%.5f,\"ask\":%.5f,\"spreadPoints\":%I64d,\"equity\":%.2f,\"openPositions\":%d}",
      _Symbol, SymbolInfoDouble(_Symbol, SYMBOL_BID), SymbolInfoDouble(_Symbol, SYMBOL_ASK),
      SymbolInfoInteger(_Symbol, SYMBOL_SPREAD), AccountInfoDouble(ACCOUNT_EQUITY), CountOpenEaPositions()
   );

   char post[], result[];
   string resHeaders;
   StringToCharArray(body, post, 0, StringLen(body));
   int code = WebRequest("POST", url, headers, 5000, post, result, resHeaders);
   if(code != 200) return 0;

   string resp = CharArrayToString(result);
   if(StringFind(resp, "\"approved\":true") < 0) return 0;
   if(StringFind(resp, "\"action\":\"BUY\"") >= 0) return 1;
   if(StringFind(resp, "\"action\":\"SELL\"") >= 0) return -1;
   return 0;
}

//+------------------------------------------------------------------+
//| Expert tick function                                             |
//+------------------------------------------------------------------+
void OnTick()
{
   double atrNow = 0.0;
   if(GetBufVal(h_atr, 1, atrNow))
      ManageOpenPositions(atrNow);

   if(InpUseCentralAISignals && !MQLInfoInteger(MQL_TESTER) && (TimeCurrent() - g_lastHeartbeat) >= InpHeartbeatSec)
      SendHeartbeat();

   if(!CheckRiskCircuitBreakers()) return;

   datetime barTime = iTime(_Symbol, InpSignalTF, 0);
   if(barTime == g_lastBarTime) return;
   g_lastBarTime = barTime;

   if(!IsSessionAndSpreadValid()) return;
   if(CountOpenEaPositions() >= InpMaxOpenPositions) return;

   double atr = 0.0;
   int localDir = EvaluateLocalQuantSignal(atr);
   int aiDir    = PollCentralAISignal();

   int finalDir = 0;
   if(InpUseCentralAISignals && !MQLInfoInteger(MQL_TESTER))
   {
      if(aiDir != 0 && (!InpAllowLocalConfirm || localDir == aiDir))
         finalDir = aiDir;
   }
   else
   {
      finalDir = localDir;
   }

   if(finalDir == 0 || atr <= 0.0) return;

   double slDist = atr * InpStopLossAtrMult;
   double tpDist = atr * InpTakeProfitAtrMult;
   double lots   = CalculateEquityRiskLots(slDist);
   if(lots <= 0.0) return;

   bool isDemo   = (AccountInfoInteger(ACCOUNT_TRADE_MODE) == ACCOUNT_TRADE_MODE_DEMO);
   bool isTester = (bool)MQLInfoInteger(MQL_TESTER);
   if(!InpLiveExecutionEnabled && !isDemo && !isTester)
   {
      Print("[AHRAXHY MT5] Approved signal ready (", (finalDir > 0 ? "BUY" : "SELL"),
            " ", DoubleToString(lots, 2), " lots) — LiveExecutionEnabled is FALSE.");
      return;
   }

   int    digits = (int)SymbolInfoInteger(_Symbol, SYMBOL_DIGITS);
   double ask    = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
   double bid    = SymbolInfoDouble(_Symbol, SYMBOL_BID);

   if(finalDir > 0)
   {
      double sl = NormalizeDouble(ask - slDist, digits);
      double tp = NormalizeDouble(ask + tpDist, digits);
      if(g_trade.Buy(lots, _Symbol, ask, sl, tp, "AHRAXHY_AI_BUY"))
      {
         Print("[AHRAXHY MT5] BUY Executed Lots=", lots, " SL=", sl, " TP=", tp);
         SendExecutionReport("BUY", g_trade.ResultOrder(), g_trade.ResultPrice() > 0 ? g_trade.ResultPrice() : ask, sl, tp, lots);
      }
   }
   else if(finalDir < 0)
   {
      double sl = NormalizeDouble(bid + slDist, digits);
      double tp = NormalizeDouble(bid - tpDist, digits);
      if(g_trade.Sell(lots, _Symbol, bid, sl, tp, "AHRAXHY_AI_SELL"))
      {
         Print("[AHRAXHY MT5] SELL Executed Lots=", lots, " SL=", sl, " TP=", tp);
         SendExecutionReport("SELL", g_trade.ResultOrder(), g_trade.ResultPrice() > 0 ? g_trade.ResultPrice() : bid, sl, tp, lots);
      }
   }
}
//+------------------------------------------------------------------+
