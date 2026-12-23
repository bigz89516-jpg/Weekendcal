// Cloudflare Worker (Gemini): يخبي مفتاح قوقل ويحلل صور الأكل
// المتغيرات السرية المطلوبة: GEMINI_KEY و APP_KEY
// اختياري: GEMINI_MODEL لتغيير اسم النموذج بدون تعديل الكود
const ORIGIN = 'https://bigz89516-jpg.github.io';

const SYS = `You analyze photos of meals, often Saudi/Gulf cuisine. Identify each distinct food item that is clearly visible and estimate its cooked weight in grams, using visual cues (plate size, hands, utensils, packaging, portion depth). Reply with ONLY one JSON object, no other text:
{"items":[{"label":"Arabic name","match":"exact name from the reference list, or null","g":number,"gmin":number,"gmax":number,"per100":{"k":number,"p":number,"c":number,"f":number},"note":"short Arabic note about assumptions such as oil, ghee, sauces or hidden ingredients"}]}
Rules: set "match" only when the item truly corresponds to a reference-list entry, copying the name exactly; when match is set, omit per100. When match is null, give realistic per100 values (kcal, protein, carbs, fat per 100 g) for that food as prepared. Be conservative: do not invent items that are not visible or described. If a user description is provided, trust it over visual guesses for ingredients, cooking oil, quantities and brand or restaurant, and split a described dish into separate items when quantities are given. If there is no image, rely only on the description. For chain-restaurant or cafe items (for example Starbucks), use the published nutrition you know for the stated size; if unsure, give a conservative estimate and say so in note. If there is no food, return {"items":[]}.`;

export default {
  async fetch(req, env) {
    const cors = {
      'access-control-allow-origin': ORIGIN,
      'access-control-allow-headers': 'content-type,x-app-key',
      'access-control-allow-methods': 'POST,OPTIONS',
    };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (req.method !== 'POST' || req.headers.get('x-app-key') !== env.APP_KEY)
      return new Response('unauthorized', { status: 401, headers: cors });
    try {
      const { image, text, mime, foods } = await req.json();
      if ((!image && !text) || (image && image.length > 3000000))
        return new Response('bad request', { status: 400, headers: cors });
      const model = env.GEMINI_MODEL || 'gemini-3.8-flash';
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: { 'x-goog-api-key': env.GEMINI_KEY, 'content-type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: SYS }] },
            contents: [{
              role: 'user',
              parts: [
                ...(image ? [{ inline_data: { mime_type: mime || 'image/jpeg', data: image } }] : []),
                { text: 'Reference list: ' + (foods || []).join(' | ') +
                  (text ? '\n\nUser description (authoritative for ingredients, quantities, cooking oil, brand or restaurant): ' + String(text).slice(0, 1500) : '') },
              ],
            }],
            generationConfig: {
              responseMimeType: 'application/json',
              maxOutputTokens: 8192,
              ...(/^gemini-([3-9]|\d\d)/.test(model) ? { thinkingConfig: { thinkingLevel: 'LOW' } } : {}),
            },
          }),
        }
      );
      if (!r.ok) {
        const st = [400, 403, 404, 429].includes(r.status) ? r.status : 502;
        const body = (await r.text()).slice(0, 200);
        return new Response('upstream ' + r.status + ': ' + body, { status: st, headers: cors });
      }
      const j = await r.json();
      const parts = ((j.candidates || [])[0] || {}).content?.parts || [];
      const t = parts.map(p => p.text || '').join('');
      const m = t.match(/\{[\s\S]*\}/);
      if (!m) return new Response('no json (' + (((j.candidates || [])[0] || {}).finishReason || 'empty') + ')', { status: 502, headers: cors });
      return new Response(m[0], { headers: { ...cors, 'content-type': 'application/json' } });
    } catch (e) {
      return new Response('error', { status: 500, headers: cors });
    }
  },
};
