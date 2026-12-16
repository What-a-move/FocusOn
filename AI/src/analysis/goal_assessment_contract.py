from __future__ import annotations

from typing import Any

from src.api.schemas import GoalClarifyRequest


def build_goal_assessment_state(request: GoalClarifyRequest) -> dict[str, Any]:
    """Build the original minimal state sent to each comparison model."""

    return {
        "goal_text": request.original_text,
        "selected_goal_text": request.selected_goal_text,
        "clarification_answers": [
            answer.model_dump(mode="json", by_alias=False)
            for answer in request.clarification_answers
        ],
    }


def build_goal_assessment_question_specs() -> dict[str, dict[str, Any]]:
    """Return model-neutral typed questions for JEV and Laya comparison."""

    return {
        "is_usable_goal": {
            "type": "noul",
            "instructions": (
                "Determine whether the effective goal in the state is a software development, "
                "computer science, IT, AI/data engineering, or practical spreadsheet/Excel "
                "skill learning goal that a developer can meaningfully perform or study "
                "during a focused session. Reject non-developer subjects (history, literature, "
                "foreign language exams or speaking practice like TOEIC/JLPT, non-IT licenses "
                "like culinary/driving/real-estate exams, non-coding video editing or 3D "
                "art/music, and pure math or statistics without explicit programming/CS/AI "
                "context), finance/trading strategy or profit analysis without explicit coding "
                "implementation (such as stock chart analysis, crypto trading profitability "
                "analysis, or AI blog monetization), everyday cooking recipes, entertainment "
                "or media watching tips, video game playing or rank-climbing guides, shopping, "
                "and casual chores. Still accept broad developer study goals (such as coding "
                "study, 코테 준비, or data structures study) and developer goals containing "
                "shorthands or abbreviations (such as ds, rq, 자구, 컴네, 운체) so later steps "
                "can clarify them. Use selected_goal_text when present, and use "
                "clarification_answers as added context."
            ),
            "criteria": {
                "true": (
                    "A learnable topic, implementation, debugging, practice, assignment, or "
                    "problem-solving goal in software development, CS, IT/data/AI engineering, "
                    "or practical Excel/computer-literacy skills: programming languages and "
                    "frameworks (Python, Java, TypeScript, React, Spring, FastAPI, SQL, C/C++, "
                    "Rust, Go, Swift, Kotlin, HTML/CSS), data structures/algorithms/coding tests "
                    "(코테, 백준, 프로그래머스, 리트코드), OS/networks/databases/compilers/system "
                    "design/security, web/mobile/backend/frontend/embedded/game programming "
                    "(coding), trading bot software implementation ONLY when programming/API "
                    "coding is explicitly stated, DevOps/cloud/Linux/Docker/Kubernetes/Git, "
                    "AI/ML/deep learning/data engineering and math explicitly tied to CS/AI/ML "
                    "implementation (e.g., PyTorch linear algebra, ML PCA), IT/data/Excel "
                    "certifications and spreadsheets (정보처리기사, SQLD, ADsP, AWS SAA, CKA, "
                    "컴퓨터활용능력/컴활, Excel VLOOKUP/pivot tables), and developer career/engineering "
                    "prep (technical interviews, developer resume/troubleshooting writeups, "
                    "GitHub README/portfolio, engineering tech blog postmortems, Figma frontend "
                    "component design)."
                ),
                "false": (
                    "Meaningless text, gibberish, or outside developer/CS/IT/Excel study: "
                    "non-IT school or humanities subjects (Korean/world history, literature, "
                    "biology, chemistry, law, accounting), pure math or statistics without "
                    "explicit programming/CS/AI context (e.g., school quadratic functions, "
                    "standalone probability/statistics/Bayes review, standalone math proofs), "
                    "foreign language study or language exams (TOEIC, TOEFL, JLPT, English "
                    "grammar/speaking/shadowing), non-IT certifications (culinary license/"
                    "한식조리기능사, driver's license, real estate/공인중개사), non-coding "
                    "creative/media hobbies (Premiere video editing, Photoshop card news, "
                    "Blender 3D modeling, drawing, guitar), finance/stock/crypto trading "
                    "strategy or profitability analysis without coding (e.g., stock chart "
                    "technical analysis, crypto auto-trading profit/strategy analysis, GPT "
                    "AdSense blog monetization), personal budgeting, household expense tracking, or "
                    "personal lifestyle/travel planners (even using Excel or Notion), everyday cooking recipes, anime/drama/YouTube watching or "
                    "algorithm/view-count growth tips, video game playing/walkthroughs/item "
                    "builds/rank-climbing guides (e.g., LoL/Valorant, Minecraft redstone), "
                    "online shopping, travel browsing, mukbang/social media, or casual chores."
                ),
            },
        },
        "has_multiple_main_goals": {
            "type": "noul",
            "instructions": (
                "Determine whether the effective goal contains two or more independent "
                "primary learning goals that should not be completed as one session goal."
            ),
            "criteria": {
                "true": (
                    "Two or more distinct subjects or independent tasks joined together "
                    "(e.g., doing task A and task B), even if both relate to software development."
                ),
                "false": "One primary goal, even if it includes subordinate steps",
            },
        },
        "has_unclear_term": {
            "type": "noul",
            "instructions": (
                "Determine whether the effective learning goal contains any unexpanded "
                "abbreviation, shorthand, syllable-clipped Korean contraction, typo, or slang "
                "that has not yet been clarified in clarification_answers."
            ),
            "criteria": {
                "true": (
                    "Contains an unexpanded 2-4 letter informal shorthand/abbreviation "
                    "(especially lowercase or ambiguous forms such as ds, rq, fe, be), "
                    "a Korean syllable-clipped contraction of a CS subject name (such as "
                    "자구, 컴구, 컴네, 운체, 알고), a typo, or slang "
                    "(even if guessable from surrounding words)."
                ),
                "false": (
                    "All terms are ordinary full Korean or English words (including short common "
                    "English words such as math, code, test, read, book, quiz, tree, heap, sort, "
                    "list, loop, node, graph, solve, study, and widely used Korean developer "
                    "terms like 코테, 백준, 프로그래머스, 리트코드, 컴활), universally established "
                    "standard technology, tool, or language names (such as Docker, React, SQL, "
                    "FastAPI, PyTorch, JWT, Java, Rust, Go, C, C++, Figma, Vim, Excel), standard "
                    "uppercase computing, algorithm, or IT certification acronyms (such as DB, OS, "
                    "UI, API, CSS, HTML, HTTP, TCP, AWS, AWS SAA, CKA, SQLD, ADsP, DP, BFS, DFS, "
                    "CI/CD, ORM, JPA, PCA, LLM, RAG), or already clarified in clarification_answers."
                ),
            },
        },
        "specificity_level": {
            "type": "score",
            "instructions": (
                "Rate how specific and actionable the effective learning goal is, using "
                "clarification_answers as context."
            ),
            "criteria": [
                "Not interpretable or unusable as a learning goal",
                "Missing essential topic or activity information",
                (
                    "Understandable but broad and should be narrowed (e.g., a broad field "
                    "or subject with only a generic verb like 'study X', 'prepare for X', "
                    "or no specific subtopic/deliverable)"
                ),
                (
                    "A clear, single, actionable learning goal naming a specific subtopic, "
                    "feature, document, or artifact plus a concrete action (e.g., writing "
                    "code, solving problems, implementing, debugging, or organizing a "
                    "specific section)"
                ),
            ],
        },
    }
