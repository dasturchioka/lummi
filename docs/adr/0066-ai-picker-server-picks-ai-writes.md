# 0066 — AI picker: the server picks, the AI only writes

Status: accepted, 2026-12-10. TZ Etap 2 §2.1 (block 7). Customer pays for the AI by use (TZ §5).

## Decision
1. **The server picks three fragrances from stock; the AI writes one or two sentences «почему вам подходит» for each.** The AI never chooses and never names a fragrance that is not in the candidate list it was given. Availability = `on hand − reserve` as everywhere (a fragrance is a candidate only if at least one sold volume is available).
2. **Five answers + optional question** (`packages/contracts/src/picker.ts`): audience (homme/femme/unisex), season, 1–3 tastes, intensity (sillage), budget (low/mid/high/any, thresholds are settings against the 30 ml price). The server scores candidates (type, season, family/notes per taste group, sillage, price band) with a stable tie-break. Fewer than three matches: it relaxes the least important criterion first (budget, then season) and sets `fewMatches` when it still cannot fill three.
3. **Refinements** (`fresher`, `cheaper`, `more`, `text`) are server rules on the same candidate set, never repeating a shown fragrance: fresher raises the fresh/citrus weight, cheaper lowers the price cap one band, more returns the next three, text is read by the server (note and family names, folded case) and also passed to the AI. At most `picker.maxClarifications` (5) per pick; each is a request.
4. **AI behind an edge** (`PickerAi`, like `ReceiptJudge`): OpenAI Responses API over REST (`OPENAI_PICKER_API_KEY`, else `OPENAI_API_KEY`; `OPENAI_PICKER_MODEL`), a fake in tests. Changed from Gemini on 2026-12-10: one provider and one bill with the receipt check (user's decision). It receives only the survey answers, the free text and the candidates (name, family, notes, season); **never a name, phone, address, id or order data**. Output is JSON `{why: {<fragranceId>: "<text>"}}` in the customer's language, validated; a text with a banned word («копия», «реплика», «оригинал», «Oil Perfume», «масляные», fragrance numbers, concentration %) or without the structure is dropped and that pick shows no text. The prompt requires «по мотивам», «вы/siz», no chemistry.
5. **No AI is a normal state, not an error**: key missing, `picker.enabled` off for the AI part, budget reached, timeout, provider error. The same three come back with `why: null`, `aiUsed: false`.
6. **Limits are settings**: `picker.enabled` (off on delivery), `picker.dailyLimit` (20 requests per customer per Tashkent day; start and each refine count; 429 `daily_limit`), `picker.maxClarifications` (5), `picker.monthlyBudget` (so'm, the customer's cap), `picker.costPerCallSom` (estimated so'm per AI call, edited as prices change), `picker.budget.lowMax` / `picker.budget.midMax`, `picker.ai.timeoutMs`. AI spend of the Tashkent month is the number of AI calls × the cost per call at the time, kept per session row (`ai_calls`, `ai_cost_som`); once spend ≥ budget the AI part stops until the 1st.
7. **Storage**: `picker_sessions` (customer, answers, question, picks, ai flags, cost, refinements, language, created/updated). The «Ароматический профиль» is the customer's last session, shown with the picked fragrances that are still in stock. «Share of picks with a purchase» = sessions with a purchase of a picked fragrance within 7 days after the pick (from orders, no client call).
8. **Audit**: switching the picker on/off, changing a limit or the budget are ordinary audited settings. Session rows are the history; they hold the customer id and no free text beyond what the customer typed (≤ 300 characters), visible to the owner only.
9. **Share card** («Поделиться»): 1080×1350 canvas like the referral card (ADR 0053), the three picks and the customer's referral link when the program is on; the link opens the shop (and the referral as usual). No AI text on the card.

## Consequences
- A wrong AI answer can only produce a wrong sentence, never a wrong product, price or stock.
- The monthly budget is an estimate from calls × cost, not an invoice; the owner compares it with the provider's bill and adjusts `picker.costPerCallSom`.
- Migration is additive (new table, new settings); the feature ships off.

## In the bot's chat (2026-12-10, talk added 2026-12-11)

The same pick also runs inside the chat: a button under the /start greeting (only while `picker.enabled`), the five questions as inline buttons whose answers travel in the callback data, then one rich message (Bot API 10.1) per fragrance (the bottle of the priced volume, brand, name, price, a web_app button, the disclaimer) and «Свежее / Дешевле / Ещё». Same service, so the same daily limit, budget and AI text checks.

**The bot talks like a person** (owner's request), only with an AI key and while the picker is on. This widens §1: besides «почему», the AI now reads the customer's words into the five answers and asks the next question. It still never chooses or names a fragrance, and never states a price or stock.
- Every private text that is not a Uzum card code or a review comment is a turn. The AI gets the last 8 turns (phones, e-mails and @handles removed before they are stored) and the answers known so far; it returns a strict JSON object: reply, intent (`pick` / `manager` / `other`), `ready`, `fresh_search` and the five answers.
- A reply with a digit, a banned word, a link or the wrong language is dropped and the server asks its own question. Orders, payment and complaints get the manager's account.
- Cards appear once the audience and a taste are known and the AI says ready, or after three messages. Later words change the pick; another person, season or budget makes a new one.
- `picker.chat.dailyMessages` (30) limits the turns a customer may use a day; each turn costs `picker.costPerCallSom` against `picker.monthlyBudget`. Over either, on a timeout or a provider error the bot offers the five-question buttons.
- State is one row per customer (`picker_chats`), reset by /start.
