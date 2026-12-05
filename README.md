# E-Commerce Search & Web Report Crew

نظام متعدد الوكلاء (CrewAI + Groq) للبحث عن المنتجات في **Amazon.eg** و**Noon** و**Jumia** ومقارنة المواصفات والأسعار، مع باك إند **FastAPI** وواجهة ويب عربية **React + Vite**.

## هيكل المشروع

```text
search_agent_crew/
├── src/           # وكلاء وأدوات CrewAI والنماذج الهيكلية (Pydantic v2)
├── api/           # باك إند FastAPI مع بث التقدم لحظيًا (SSE) وسجل العمليات
├── frontend/      # واجهة React + Vite + TypeScript + Tailwind (عربي RTL)
├── main.py        # تشغيل CLI المباشر للـ Crew
├── pyproject.toml
└── uv.lock
```

## التشغيل المحلي

### 1) إعداد متغيرات البيئة
انسخ `.env.example` إلى `.env` وضع مفتاح Groq الخاص بك:

```bash
cp .env.example .env
```

### 2) تشغيل الباك إند (FastAPI)

```bash
uv sync --frozen
uv pip freeze > /tmp/uv-constraints.txt
uv pip install --constraint /tmp/uv-constraints.txt -r api/requirements.txt
uv run --no-sync python -m uvicorn api.app:app --reload --port 8000
```

- توثيق الـ API التفاعلي: http://localhost:8000/docs

### 3) تشغيل الفرونت إند (React + Vite)

```bash
cd frontend
npm install
npm run dev
```

- الواجهة: http://localhost:5173

