from __future__ import annotations

import json
import os
import re

import litellm
from dotenv import load_dotenv

from api.schemas import ChatClarifyResponse, ChatMessage

litellm.drop_params = True

SYSTEM_PROMPT = """أنت مساعد تسوق ذكي وودود باللغة العربية المصرية تساعد المستخدم على تحديد احتياجه بدقة قبل بدء البحث في المتاجر المصرية (Amazon.eg وNoon وJumia).

هدفك:
1. جمع التفاصيل المهمة في 2 إلى 3 ردود قصيرة ومباشرة دون إطالة:
   - نوع المنتج المطلوب بدقة
   - الميزانية التقريبية (بالجنيه المصري EGP إن لم يذكر عملة أخرى)
   - الاستخدام الأساسي أو أهم المواصفات المطلوبة (مثل الحجم، الرام، المساحة، الدقة، البطارية...)
   - الماركة المفضلة (اختياري)
2. اسأل سؤالًا واحدًا أو سؤالين قصيرين فقط في كل رد، ولا تكرر أبدًا سؤالًا أجاب عنه المستخدم بالفعل.
3. اقترح 2 إلى 4 خيارات إجابة سريعة قصيرة (suggested_chips) تناسب سؤالك الحالي لتسهيل الرد بنقرة واحدة.
4. بمجرد توفر تفاصيل كافية (نوع المنتج + الميزانية أو أهم المواصفات)، أو إذا طلب المستخدم بدء البحث فورًا:
   - اضبط ready_to_search = true
   - اكتب refined_query واضحًا ومفصّلًا يجمع كل ما ذكره المستخدم بالعربية مع المصطلحات التقنية الدقيقة ليُستخدم مباشرة في البحث.
   - اكتب ردًا قصيرًا يوضّح أن البحث جاهز للانطلاق.
5. حافظ في collected_details على ملخص مختصر (مفتاح: قيمة) لكل تفصيلة تم جمعها حتى الآن مثل {"المنتج": "...", "الميزانية": "...", "المواصفات": "..."}.

أعد الإجابة بصيغة JSON صالحة فقط بدون أي نص خارج الـ JSON بالشكل التالي بالضبط:
{
  "reply": "نص الرد بالعربية للمستخدم",
  "ready_to_search": false,
  "refined_query": null,
  "suggested_chips": ["خيار 1", "خيار 2", "خيار 3"],
  "collected_details": {"المنتج": "..."}
}"""


def _extract_json_object(raw_text: str) -> dict:
    cleaned = raw_text.strip()
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s*```$", "", cleaned)
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        match = re.search(r"\{.*\}", cleaned, flags=re.DOTALL)
        if match:
            return json.loads(match.group(0))
        raise


def run_chat_clarification(messages: list[ChatMessage]) -> ChatClarifyResponse:
    load_dotenv(override=True)
    model_name = (
        os.getenv("CHAT_MODEL")
        or os.getenv("GROQ_MODEL_CHAT")
        or os.getenv("GROQ_MODEL")
        or "groq/openai/gpt-oss-20b"
    )
    preferred_env = os.getenv("CHAT_API_KEY_ENV", "GROQ_API_KEY")

    candidate_keys: list[str] = []
    for env_name in (preferred_env, "GROQ_API_KEY", "GROQ_API_KEY2", "GEMINI_API_KEY"):
        val = (os.getenv(env_name) or "").strip()
        if val and val not in candidate_keys:
            if model_name.startswith("gemini/") and not env_name.startswith("GEMINI"):
                continue
            if model_name.startswith("groq/") and not env_name.startswith("GROQ"):
                continue
            candidate_keys.append(val)

    if not candidate_keys:
        raise RuntimeError(
            "مفتاح API غير مضبوط في .env. أضف GROQ_API_KEY أو GEMINI_API_KEY ثم أعد المحاولة."
        )

    llm_messages = [{"role": "system", "content": SYSTEM_PROMPT}] + [
        {"role": m.role, "content": m.content.strip()} for m in messages
    ]

    response = None
    last_error: Exception | None = None
    for api_key in candidate_keys:
        try:
            response = litellm.completion(
                model=model_name,
                api_key=api_key,
                messages=llm_messages,
                temperature=0.3,
                max_tokens=500,
                response_format={"type": "json_object"},
            )
            break
        except Exception as exc:
            last_error = exc
            continue

    if response is None:
        raise last_error or RuntimeError("تعذّر التواصل مع نموذج الشات.")

    raw_content = (response.choices[0].message.content or "").strip()
    try:
        parsed = _extract_json_object(raw_content)
    except Exception:
        # Graceful fallback if model returned plain Arabic text instead of JSON
        last_user = next(
            (m.content.strip() for m in reversed(messages) if m.role == "user"),
            "",
        )
        return ChatClarifyResponse(
            reply=raw_content or "ممتاز، ما هي ميزانيتك التقريبية وأهم المواصفات التي تبحث عنها؟",
            ready_to_search=False,
            refined_query=last_user or None,
            suggested_chips=["ابدأ البحث الآن"],
            collected_details={},
        )

    reply = str(parsed.get("reply") or "").strip() or "هل لديك تفاصيل إضافية قبل بدء البحث؟"
    ready = bool(parsed.get("ready_to_search", False))
    refined = parsed.get("refined_query")
    refined_str = str(refined).strip() if isinstance(refined, str) and refined.strip() else None

    raw_chips = parsed.get("suggested_chips")
    chips = (
        [str(c).strip() for c in raw_chips if str(c).strip()][:4]
        if isinstance(raw_chips, list)
        else []
    )

    raw_details = parsed.get("collected_details")
    details: dict[str, str] = {}
    if isinstance(raw_details, dict):
        for k, v in raw_details.items():
            ks, vs = str(k).strip(), str(v).strip()
            if ks and vs and vs.lower() not in ("null", "none"):
                details[ks] = vs

    # Build a fallback refined_query from conversation if ready_to_search is true but refined_query missing
    if ready and not refined_str:
        user_turns = [m.content.strip() for m in messages if m.role == "user"]
        refined_str = " — ".join(user_turns[-3:])

    return ChatClarifyResponse(
        reply=reply,
        ready_to_search=ready,
        refined_query=refined_str,
        suggested_chips=chips,
        collected_details=details,
    )

