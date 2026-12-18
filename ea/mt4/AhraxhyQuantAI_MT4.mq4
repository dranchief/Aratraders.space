//+------------------------------------------------------------------+
//|                                          AhraxhyQuantAI_MT4.mq4  |
//|                  AHRAXHY QUANT AI — Institutional Forex MT4 EA   |
//|     Multi-Pair FX + XAUUSD Gold Scalper · Zero Martingale/Grid   |
//+------------------------------------------------------------------+
#property copyright "AHRAXHY QUANT AI"
#property version   "2.00"
#property strict

//--- Connection to AHRAXHY QUANT AI Central Backend
input string   InpBackendUrl           = "https://aratraders.space";    // Add URL to Tools -> Options -> Expert Advisors -> Allow WebRequest
input string   InpBridgeToken          = "";                            // Set AHRAXHY_EA_BRIDGE_SECRET
input bool     InpUseCentralAISignals  = true;                          // Poll central AI Quant Brain & Unified Risk Engine
input bool     InpAllowLocalConfirm    = true;                          // Require local MQL4 technical & spread confirmation
input int      InpHeartbeatSec         = 30;                            // Heartbeat interval (seconds)

//--- Institutional Risk Management (Mandatory — Never Bypassed)
input double   InpRiskPerTradePct      = 0.50;   // Conservative Risk % per trade (Equity-based)
input double   InpMaxDailyLossPct      = 3.00;   // Hard Daily Loss Limit (%)
input double   InpMaxDrawdownPct       = 8.00;   // Hard Portfolio Max Drawdown Kill-Switch (%)
input int      InpMaxOpenPositions     = 3;      // Max concurrent positions across symbol
input double   InpMaxSpreadPoints      = 30.0;   // Max allowed spread in points (e.g. 30 pts = 3.0 pips / $0.30 Gold)
input int      InpMaxSlippagePoints    = 15;     // Max order slippage in points
input bool     InpLiveExecutionEnabled = false;  // SAFETY: Keep FALSE until verified on Demo & Strategy Tester

//--- Strategy & Gold / FX Technical Parameters
input ENUM_TIMEFRAMES InpSignalTF      = PERIOD_M15; // Primary Signal Timeframe
input ENUM_TIMEFRAMES InpTrendTF       = PERIOD_H1;  // Higher-Timeframe Trend Confirmation
input int      InpFastEmaPeriod        = 20;
input int      InpSlowEmaPeriod        = 50;
input int      InpTrendEmaPeriod       = 200;
input int      InpRsiPeriod            = 14;
input int      InpAtrPeriod            = 14;
input double   InpStopLossAtrMult      = 1.60;   // Hard Stop Loss = ATR * Multiplier
input double   InpTakeProfitAtrMult    = 3.20;   // Target Take Profit = ATR * Multiplier (1:2 R:R)
input double   InpBreakEvenAtrMult     = 1.20;   // Move SL to Break-Even after +1.2x ATR
input double   InpTrailStartAtrMult    = 1.60;   // Start Trailing Stop after +1.6x ATR
input double   InpTrailStepAtrMult     = 0.80;   // Trailing distance in ATR
input bool     InpPartialCloseAtTP1    = true;   // Close 50% at 1:1.2 R:R & move SL to Break-Even
input int      InpSessionStartHour     = 7;      // Broker Server Hour (London Open)
input int      InpSessionEndHour       = 20;     // Broker Server Hour (NY Afternoon)
input bool     InpBlockNewsRollover    = true;   // Block low-liquidity rollover hours (22:00-01:00)
input int      InpMagicNumber          = 202604; // Unique EA Magic Number

//--- Runtime State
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
      Print("[AHRAXHY MT4] Invalid RiskPerTradePct. Must be between 0.05 and 5.0.");
      return(INIT_PARAMETERS_INCORRECT);
   }
   g_peakEquity       = AccountEquity();
   g_dailyStartEquity = AccountEquity();
   g_lastDayOfYear    = DayOfYear();
   g_killSwitchActive = false;

   Print("[AHRAXHY QUANT AI MT4] Initialized on ", Symbol(),
         " | Mode: ", (InpLiveExecutionEnabled ? "LIVE" : "SIGNAL-ONLY/SAFE"),
         " | Risk: ", DoubleToStr(InpRiskPerTradePct, 2), "% | Hard SL Mandatory (Zero Martingale)");

   if(InpUseCentralAISignals && StringLen(InpBackendUrl) > 8 && !IsTesting())
      SendHeartbeat();

   return(INIT_SUCCEEDED);
}

//+------------------------------------------------------------------+
//| Expert deinitialization function                                 |
//+------------------------------------------------------------------+
void OnDeinit(const int reason)
{
   Print("[AHRAXHY QUANT AI MT4] Deinitialized. Reason=", reason);
}

//+------------------------------------------------------------------+
//| Risk Guardrails — AI Can NEVER Bypass                            |
//+------------------------------------------------------------------+
bool CheckRiskCircuitBreakers()
{
   double eq = AccountEquity();
   if(eq > g_peakEquity) g_peakEquity = eq;

   if(DayOfYear() != g_lastDayOfYear)
   {
      g_dailyStartEquity = eq;
      g_lastDayOfYear    = DayOfYear();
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
   double spreadPts = MarketInfo(Symbol(), MODE_SPREAD);
   if(spreadPts > InpMaxSpreadPoints) return false;

   int hr = TimeHour(TimeCurrent());
   if(InpBlockNewsRollover && (hr >= 22 || hr < 1)) return false;
   if(hr < InpSessionStartHour || hr > InpSessionEndHour) return false;
   return true;
}

int CountOpenEaOrders()
{
   int count = 0;
   for(int i = OrdersTotal() - 1; i >= 0; i--)
   {
      if(OrderSelect(i, SELECT_BY_POS, MODE_TRADES))
      {
         if(OrderSymbol() == Symbol() && OrderMagicNumber() == InpMagicNumber)
            count++;
      }
   }
   return count;
}

double CalculateEquityRiskLots(double stopDistancePrice)
{
   if(stopDistancePrice <= 0.0) return 0.0;
   double riskUsd    = AccountEquity() * (InpRiskPerTradePct / 100.0);
   double tickValue  = MarketInfo(Symbol(), MODE_TICKVALUE);
   double tickSize   = MarketInfo(Symbol(), MODE_TICKSIZE);
   double minLot     = MarketInfo(Symbol(), MODE_MINLOT);
   double maxLot     = MarketInfo(Symbol(), MODE_MAXLOT);
   double lotStep    = MarketInfo(Symbol(), MODE_LOTSTEP);

   if(tickValue <= 0.0 || tickSize <= 0.0 || lotStep <= 0.0) return minLot;

   double ticksInStop = stopDistancePrice / tickSize;
   double rawLots     = riskUsd / (ticksInStop * tickValue);
   double stepped     = MathFloor(rawLots / lotStep) * lotStep;

   if(stepped < minLot) stepped = minLot;
   if(stepped > maxLot) stepped = maxLot;
   return NormalizeDouble(stepped, 2);
}

//+------------------------------------------------------------------+
//| Position Management: Partial Close + Break-Even + ATR Trailing   |
//+------------------------------------------------------------------+
void ManageOpenPositions(double atrVal)
{
   if(atrVal <= 0.0) return;

   for(int i = OrdersTotal() - 1; i >= 0; i--)
   {
      if(!OrderSelect(i, SELECT_BY_POS, MODE_TRADES)) continue;
      if(OrderSymbol() != Symbol() || OrderMagicNumber() != InpMagicNumber) continue;

      double openPrice = OrderOpenPrice();
      double sl        = OrderStopLoss();
      double tp        = OrderTakeProfit();
      double lots      = OrderLots();
      double minLot    = MarketInfo(Symbol(), MODE_MINLOT);
      double lotStep   = MarketInfo(Symbol(), MODE_LOTSTEP);

      if(OrderType() == OP_BUY)
      {
         double profitDist = Bid - openPrice;

         // Partial close 50% at TP1 (only if comment does not contain [P1])
         if(InpPartialCloseAtTP1 && profitDist >= atrVal * InpBreakEvenAtrMult && StringFind(OrderComment(), "P1") < 0)
         {
            double halfLots = MathFloor((lots * 0.5) / lotStep) * lotStep;
            if(halfLots >= minLot && (lots - halfLots) >= minLot)
            {
               bool closed = OrderClose(OrderTicket(), NormalizeDouble(halfLots, 2), Bid, InpMaxSlippagePoints, clrGold);
               if(closed) Print("[AHRAXHY MT4] Partial TP1 closed 50% BUY ticket=", OrderTicket());
            }
         }

         // Break-Even Protection
         if(profitDist >= atrVal * InpBreakEvenAtrMult && sl < openPrice)
         {
            double bePrice = NormalizeDouble(openPrice + 2 * Point, Digits);
            bool modBE = OrderModify(OrderTicket(), openPrice, bePrice, tp, 0, clrAqua);
            if(modBE) sl = bePrice;
         }

         // ATR Trailing Stop
         if(profitDist >= atrVal * InpTrailStartAtrMult)
         {
            double newSL = NormalizeDouble(Bid - atrVal * InpTrailStepAtrMult, Digits);
            if(newSL > sl + 2 * Point)
               bool modTr = OrderModify(OrderTicket(), openPrice, newSL, tp, 0, clrLime);
         }
      }
      else if(OrderType() == OP_SELL)
      {
         double profitDist = openPrice - Ask;

         if(InpPartialCloseAtTP1 && profitDist >= atrVal * InpBreakEvenAtrMult && StringFind(OrderComment(), "P1") < 0)
         {
            double halfLots = MathFloor((lots * 0.5) / lotStep) * lotStep;
            if(halfLots >= minLot && (lots - halfLots) >= minLot)
            {
               bool closed = OrderClose(OrderTicket(), NormalizeDouble(halfLots, 2), Ask, InpMaxSlippagePoints, clrGold);
               if(closed) Print("[AHRAXHY MT4] Partial TP1 closed 50% SELL ticket=", OrderTicket());
            }
         }

         if(profitDist >= atrVal * InpBreakEvenAtrMult && (sl > openPrice || sl == 0.0))
         {
            double bePrice = NormalizeDouble(openPrice - 2 * Point, Digits);
            bool modBE = OrderModify(OrderTicket(), openPrice, bePrice, tp, 0, clrAqua);
            if(modBE) sl = bePrice;
         }

         if(profitDist >= atrVal * InpTrailStartAtrMult)
         {
            double newSL = NormalizeDouble(Ask + atrVal * InpTrailStepAtrMult, Digits);
            if(newSL < sl - 2 * Point || sl == 0.0)
               bool modTr = OrderModify(OrderTicket(), openPrice, newSL, tp, 0, clrLime);
         }
      }
   }
}

//+------------------------------------------------------------------+
//| Local Multi-Timeframe Quantitative Confirmation                  |
//| Returns: +1 (BUY), -1 (SELL), 0 (NO TRADE / UNSUITABLE MARKET)   |
//+------------------------------------------------------------------+
int EvaluateLocalQuantSignal(double &outAtr)
{
   double emaFast1  = iMA(Symbol(), InpSignalTF, InpFastEmaPeriod, 0, MODE_EMA, PRICE_CLOSE, 1);
   double emaSlow1  = iMA(Symbol(), InpSignalTF, InpSlowEmaPeriod, 0, MODE_EMA, PRICE_CLOSE, 1);
   double emaFast2  = iMA(Symbol(), InpSignalTF, InpFastEmaPeriod, 0, MODE_EMA, PRICE_CLOSE, 2);
   double emaSlow2  = iMA(Symbol(), InpSignalTF, InpSlowEmaPeriod, 0, MODE_EMA, PRICE_CLOSE, 2);
   double htfTrend  = iMA(Symbol(), InpTrendTF, InpTrendEmaPeriod, 0, MODE_EMA, PRICE_CLOSE, 1);
   double htfClose  = iClose(Symbol(), InpTrendTF, 1);
   double rsi1      = iRSI(Symbol(), InpSignalTF, InpRsiPeriod, PRICE_CLOSE, 1);
   double close1    = iClose(Symbol(), InpSignalTF, 1);
   outAtr           = iATR(Symbol(), InpSignalTF, InpAtrPeriod, 1);

   if(outAtr <= 0.0) return 0;

   // Avoid dead/choppy market where spread eats > 25% of ATR
   double spreadPrice = MarketInfo(Symbol(), MODE_SPREAD) * Point;
   if(spreadPrice > outAtr * 0.25) return 0;

   bool bullTrend  = (htfClose > htfTrend) && (emaFast1 > emaSlow1);
   bool bearTrend  = (htfClose < htfTrend) && (emaFast1 < emaSlow1);
   bool bullCross  = (emaFast2 <= emaSlow2 && emaFast1 > emaSlow1) || (close1 > emaFast1 && rsi1 >= 52.0 && rsi1 <= 68.0);
   bool bearCross  = (emaFast2 >= emaSlow2 && emaFast1 < emaSlow1) || (close1 < emaFast1 && rsi1 <= 48.0 && rsi1 >= 32.0);

   if(bullTrend && bullCross) return 1;
   if(bearTrend && bearCross) return -1;
   return 0;
}

//+------------------------------------------------------------------+
//| Secure Backend Communication via MT4 WebRequest                  |
//+------------------------------------------------------------------+
void SendHeartbeat()
{
   string url     = InpBackendUrl + "/api/quant/ea/heartbeat";
   string headers = "Content-Type: application/json\r\nX-EA-Bridge-Key: " + InpBridgeToken + "\r\n";
   string body    = StringFormat(
      "{\"platform\":\"MT4\",\"account\":\"%d\",\"broker\":\"%s\",\"symbol\":\"%s\",\"equity\":%.2f,\"balance\":%.2f,\"openPositions\":%d,\"spreadPoints\":%.1f,\"killSwitch\":%s}",
      AccountNumber(), AccountCompany(), Symbol(), AccountEquity(), AccountBalance(),
      CountOpenEaOrders(), MarketInfo(Symbol(), MODE_SPREAD), (g_killSwitchActive ? "true" : "false")
   );

   char post[];
   char result[];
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

void SendExecutionReport(string action, int ticket, double fillPrice, double sl, double tp, double lots)
{
   if(StringLen(InpBackendUrl) < 10 || IsTesting()) return;
   string url     = InpBackendUrl + "/api/quant/ea/execution-report";
   string headers = "Content-Type: application/json\r\nX-EA-Bridge-Key: " + InpBridgeToken + "\r\n";
   string body    = StringFormat(
      "{\"platform\":\"MT4\",\"account\":\"%d\",\"ticket\":\"%d\",\"symbol\":\"%s\",\"action\":\"%s\",\"fillPrice\":%.5f,\"stopLoss\":%.5f,\"takeProfit\":%.5f,\"lots\":%.2f}",
      AccountNumber(), ticket, Symbol(), action, fillPrice, sl, tp, lots
   );
   char post[];
   char result[];
   string resHeaders;
   StringToCharArray(body, post, 0, StringLen(body));
   WebRequest("POST", url, headers, 5000, post, result, resHeaders);
}

int PollCentralAISignal()
{
   if(!InpUseCentralAISignals || StringLen(InpBackendUrl) < 10 || IsTesting()) return 0;

   string url     = InpBackendUrl + "/api/quant/ea/signal";
   string headers = "Content-Type: application/json\r\nX-EA-Bridge-Key: " + InpBridgeToken + "\r\n";
   string body    = StringFormat(
      "{\"platform\":\"MT4\",\"symbol\":\"%s\",\"bid\":%.5f,\"ask\":%.5f,\"spreadPoints\":%.1f,\"equity\":%.2f,\"openPositions\":%d}",
      Symbol(), Bid, Ask, MarketInfo(Symbol(), MODE_SPREAD), AccountEquity(), CountOpenEaOrders()
   );

   char post[];
   char result[];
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
   double atrNow = iATR(Symbol(), InpSignalTF, InpAtrPeriod, 1);
   ManageOpenPositions(atrNow);

   if(InpUseCentralAISignals && !IsTesting() && (TimeCurrent() - g_lastHeartbeat) >= InpHeartbeatSec)
      SendHeartbeat();

   if(!CheckRiskCircuitBreakers()) return;

   // Evaluate new entries strictly once per closed bar (prevents duplicate spam orders)
   datetime barTime = iTime(Symbol(), InpSignalTF, 0);
   if(barTime == g_lastBarTime) return;
   g_lastBarTime = barTime;

   if(!IsSessionAndSpreadValid()) return;
   if(CountOpenEaOrders() >= InpMaxOpenPositions) return;

   double atr = 0.0;
   int localDir = EvaluateLocalQuantSignal(atr);
   int aiDir    = PollCentralAISignal();

   int finalDir = 0;
   if(InpUseCentralAISignals && !IsTesting())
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

   if(!InpLiveExecutionEnabled && !IsTesting() && !IsDemo())
   {
      Print("[AHRAXHY MT4] Signal ready (", (finalDir > 0 ? "BUY" : "SELL"),
            " ", DoubleToStr(lots, 2), " lots) — LiveExecutionEnabled is FALSE (safe mode).");
      return;
   }

   if(finalDir > 0)
   {
      double sl = NormalizeDouble(Ask - slDist, Digits);
      double tp = NormalizeDouble(Ask + tpDist, Digits);
      int ticket = OrderSend(Symbol(), OP_BUY, lots, Ask, InpMaxSlippagePoints, sl, tp, "AHRAXHY_AI_BUY", InpMagicNumber, 0, clrEmerald);
      if(ticket > 0)
      {
         Print("[AHRAXHY MT4] BUY Executed Ticket=", ticket, " Lots=", lots, " SL=", sl, " TP=", tp);
         SendExecutionReport("BUY", ticket, Ask, sl, tp, lots);
      }
   }
   else if(finalDir < 0)
   {
      double sl = NormalizeDouble(Bid + slDist, Digits);
      double tp = NormalizeDouble(Bid - tpDist, Digits);
      int ticket = OrderSend(Symbol(), OP_SELL, lots, Bid, InpMaxSlippagePoints, sl, tp, "AHRAXHY_AI_SELL", InpMagicNumber, 0, clrCrimson);
      if(ticket > 0)
      {
         Print("[AHRAXHY MT4] SELL Executed Ticket=", ticket, " Lots=", lots, " SL=", sl, " TP=", tp);
         SendExecutionReport("SELL", ticket, Bid, sl, tp, lots);
      }
   }
}
//+------------------------------------------------------------------+
