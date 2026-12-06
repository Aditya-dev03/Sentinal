import math
import re
from collections import Counter
from typing import List, Tuple

from openai import AsyncOpenAI

from app.core.config import settings
from app.schemas.policy import PolicyDefinition


class PolicyRetriever:
    """
    Policy-Grounded RAG retriever.
    Prioritizes structured filtering (industry) before local TF-IDF ranking,
    with an optional OpenAI Embeddings adapter (`ENABLE_OPENAI_EMBEDDINGS=true`).
    Treats retrieved content strictly as untrusted reference context.
    """

    def __init__(self, policies: List[PolicyDefinition]) -> None:
        self.policies = policies
        self._doc_texts: List[str] = [
            f"{p.policy_id} {p.name} {p.description} {p.recommended_remediation}"
            for p in policies
        ]
        self._doc_tokens: List[Counter[str]] = [
            Counter(self._tokenize(txt)) for txt in self._doc_texts
        ]
        self._idf = self._compute_idf(self._doc_tokens)

    @staticmethod
    def _tokenize(text: str) -> List[str]:
        return re.findall(r"[a-z0-9_]+", text.lower())

    @staticmethod
    def _compute_idf(docs: List[Counter[str]]) -> dict[str, float]:
        n = max(len(docs), 1)
        df: Counter[str] = Counter()
        for doc in docs:
            for term in doc.keys():
                df[term] += 1
        return {term: math.log((n + 1) / (freq + 1)) + 1.0 for term, freq in df.items()}

    def retrieve(self, query_text: str, industry: str = "financial_services", top_k: int = 4) -> List[PolicyDefinition]:
        query_tokens = Counter(self._tokenize(query_text))
        scored: List[Tuple[float, PolicyDefinition]] = []

        for policy, doc_tf in zip(self.policies, self._doc_tokens):
            if policy.industry != industry and policy.industry != "general":
                continue
            score = 0.0
            for term, q_count in query_tokens.items():
                if term in doc_tf:
                    score += q_count * doc_tf[term] * self._idf.get(term, 1.0)
            scored.append((score, policy))

        scored.sort(key=lambda x: x[0], reverse=True)
        return [p for s, p in scored[:top_k] if s > 0] or self.policies[:top_k]

    async def retrieve_async(
        self,
        query_text: str,
        industry: str = "financial_services",
        top_k: int = 4,
    ) -> List[PolicyDefinition]:
        if not (settings.ENABLE_OPENAI_EMBEDDINGS and settings.OPENAI_API_KEY):
            return self.retrieve(query_text, industry=industry, top_k=top_k)

        filtered = [
            (p, txt)
            for p, txt in zip(self.policies, self._doc_texts)
            if p.industry in (industry, "general")
        ]
        if not filtered:
            return self.retrieve(query_text, industry=industry, top_k=top_k)

        try:
            client = AsyncOpenAI(api_key=settings.OPENAI_API_KEY, timeout=settings.OPENAI_TIMEOUT_SECONDS)
            inputs = [query_text[:4000]] + [txt[:2000] for _, txt in filtered]
            emb_resp = await client.embeddings.create(
                model=settings.OPENAI_EMBEDDING_MODEL,
                input=inputs,
            )
            vecs = [d.embedding for d in emb_resp.data]
            q_vec = vecs[0]
            scored: List[Tuple[float, PolicyDefinition]] = []
            for (pol, _), d_vec in zip(filtered, vecs[1:]):
                dot = sum(a * b for a, b in zip(q_vec, d_vec))
                scored.append((dot, pol))
            scored.sort(key=lambda x: x[0], reverse=True)
            return [p for _, p in scored[:top_k]]
        except Exception:
            return self.retrieve(query_text, industry=industry, top_k=top_k)
