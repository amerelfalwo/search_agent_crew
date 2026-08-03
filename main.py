import os
import sys
from pathlib import Path
from dotenv import load_dotenv
from src import ProductSearchCrew

def main():
    load_dotenv()

    # Ensure output directory exists
    output_dir = Path("output")
    output_dir.mkdir(exist_ok=True)

    # Check for Groq API key
    groq_api_key = os.getenv("GROQ_API_KEY")
    if not groq_api_key:
        print("⚠️ Warning: GROQ_API_KEY is not set in environment or .env file.")
        print("Please set GROQ_API_KEY=your_key in the .env file before running.")
        print("Example: export GROQ_API_KEY='gsk_...'")
        print()

    # Get query from CLI args or prompt
    if len(sys.argv) > 1:
        query = " ".join(sys.argv[1:])
    else:
        query = "سماعات بلوتوث انكر اقل من 2000 جنيه"

    print("==================================================================")
    print("🚀 Starting 4-Agent E-Commerce Product Search & HTML Web Crew")
    print(f"🔍 Product Request: '{query}'")
    print("🤖 LLM Provider: Groq (llama-3.3-70b-versatile)")
    print("==================================================================\n")

    inputs = {
        'user_query': query
    }

    try:
        search_crew = ProductSearchCrew()
        result = search_crew.crew().kickoff(inputs=inputs)

        print("\n==================================================================")
        print("🎉 Crew Execution Completed Successfully!")
        print("🌐 HTML Web Report Generated at: output/report.html")
        print("==================================================================")

        return result
    except Exception as e:
        print(f"\n❌ Error during crew execution: {str(e)}")
        sys.exit(1)

if __name__ == "__main__":
    main()
