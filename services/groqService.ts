
import Groq from 'groq-sdk';
import { ResourceLink, SearchState } from '../types';
import { extractTextFromPdfBase64 } from './pdfTextExtractor';

const GROQ_MODEL = 'llama-3.3-70b-versatile';

const getAIClient = () => {
  const apiKey = (import.meta.env.VITE_GROQ_API_KEY ?? '').trim();
  if (!apiKey) {
    throw new Error('Missing VITE_GROQ_API_KEY in .env.local');
  }
  return new Groq({ apiKey, dangerouslyAllowBrowser: true });
};

const toChatText = (response: Groq.Chat.ChatCompletion) =>
  response.choices?.[0]?.message?.content?.toString().trim() || '';

const complete = async (
  messages: Array<{ role: 'system' | 'assistant' | 'user'; content: string }>,
  maxCompletionTokens = 2048
) => {
  const ai = getAIClient();
  const response = await ai.chat.completions.create({
    model: GROQ_MODEL,
    messages,
    temperature: 0.3,
    max_completion_tokens: maxCompletionTokens,
    stream: false
  });
  return toChatText(response);
};

export const findVTUSyllabus = async (search: SearchState): Promise<{ text: string; links: ResourceLink[] }> => {
  const prompt = `Find and summarize the official VTU syllabus for ${search.branch}, ${search.semester} under ${search.scheme}. Provide a clear breakdown of modules. Focus on official university links.`;
  const text = await complete([{ role: 'user', content: prompt }], 2048);
  return { text: text || 'No syllabus found.', links: [] };
};

export const findVTUNotes = async (search: SearchState): Promise<{ text: string; links: ResourceLink[] }> => {
  const prompt = `Find DIRECT module-wise notes, PDF question banks, and study materials for the VTU subject "${search.subject}" (${search.branch}, ${search.semester}).
YOU MUST PRIORITIZE AND SEARCH SPECIFICALLY within these domains: "vtucode.in", "vtu-circle.com", "vtunotesforall.com", and "azdocuments.in".
Do not provide generic university homepages. Provide direct resource page URLs where students can download PDFs.`;

  const text = await complete([{ role: 'user', content: prompt }], 2048);
  return { text: text || 'No specific PDF notes indexed. Try refining the subject name.', links: [] };
};

export const teacherAssistantTask = async (
  task: 'LESSON' | 'QP' | 'QUIZ' | 'DOC_ANALYZE',
  search: SearchState
): Promise<{ text: string }> => {
  let prompt = '';
  let documentContext = '';

  const shouldUseDocument = task === 'QP' || task === 'QUIZ' || task === 'DOC_ANALYZE';
  if (shouldUseDocument && search.pdfBase64) {
    const extractedText = await extractTextFromPdfBase64(search.pdfBase64);
    if (!extractedText) {
      throw new Error('Could not read text from the uploaded PDF. Please upload a text-based PDF (not a scanned image).');
    }
    documentContext = `
UPLOADED PDF CONTEXT:
Use ONLY this extracted document context when building the response. If required details are missing, state what is missing.

${extractedText}`;
  }

  switch (task) {
    case 'LESSON':
      prompt = `Create a professional, highly structured VTU-compliant lesson plan for ${search.subject} (${search.branch}).
Scheme: ${search.scheme}. Total classes available: ${search.numClasses}.

REQUIRED STRUCTURE:
1. ### Course Objectives: List 3-5 core goals.
2. ### Detailed Schedule Table:
   Use a Markdown table with columns: | Module | Week/Lec | Detailed Topics | Teaching Method | Hours |.
   Ensure the topics are divided logically across the total ${search.numClasses} classes.
3. ### Module Summary: Brief description of each of the 5 modules.
4. ### Course Outcomes (COs): List 5 measurable outcomes using Bloom's Taxonomy.
5. ### Recommended Textbooks: Standard VTU-approved references.

HOD Governance Rules to follow: ${search.hodRules || 'None'}`;
      break;
    case 'QP':
      if (search.qpType === 'INTERNAL_40') {
        prompt = `Draft an INTERNAL question paper for ${search.subject} (${search.branch}).
Scheme: ${search.scheme}. Difficulty Level: ${search.difficulty}.
MANDATORY PATTERN:
- Total marks must be exactly 40.
- Each question must be 10 marks.
- Create exactly 4 question slots (Q1 to Q4), each worth 10 marks.
- Each slot must contain optional questions from the same module: Qx(a) OR Qx(b).
- Cover modules in a balanced way.
STRICT SECTION ISOLATION RULES:
- Keep all answers out of the question section.
- Put answers only in a separate final section titled "### Answer Key".
OUTPUT FORMAT (Markdown):
### Internal QP (40 Marks)
Q1 (Module ...): (a) ... (10 Marks) OR (b) ... (10 Marks)
Q2 (Module ...): (a) ... (10 Marks) OR (b) ... (10 Marks)
Q3 (Module ...): (a) ... (10 Marks) OR (b) ... (10 Marks)
Q4 (Module ...): (a) ... (10 Marks) OR (b) ... (10 Marks)
### Answer Key
Q1: a->..., b->...
Q2: a->..., b->...
Q3: a->..., b->...
Q4: a->..., b->...
HOD Governance Rules to follow: ${search.hodRules || 'None'}`;
      } else {
        prompt = `Draft a FINAL EXAM question paper for ${search.subject} (${search.branch}).
Scheme: ${search.scheme}. Difficulty Level: ${search.difficulty}.
MANDATORY PATTERN:
- Total marks must be exactly 100.
- Every question must be 10 marks.
- Use all 5 modules.
- Every module must include optional questions.
- Create exactly 10 question slots total (2 slots per module), each 10 marks.
- Every slot must have two options from the same module: Qx(a) OR Qx(b).
STRICT SECTION ISOLATION RULES:
- Keep all answers out of the question section.
- Put answers only in a separate final section titled "### Answer Key".
OUTPUT FORMAT (Markdown):
### Final Exam QP (100 Marks)
#### Module 1
Q1: (a) ... (10 Marks) OR (b) ... (10 Marks)
Q2: (a) ... (10 Marks) OR (b) ... (10 Marks)
#### Module 2
Q3: (a) ... (10 Marks) OR (b) ... (10 Marks)
Q4: (a) ... (10 Marks) OR (b) ... (10 Marks)
#### Module 3
Q5: (a) ... (10 Marks) OR (b) ... (10 Marks)
Q6: (a) ... (10 Marks) OR (b) ... (10 Marks)
#### Module 4
Q7: (a) ... (10 Marks) OR (b) ... (10 Marks)
Q8: (a) ... (10 Marks) OR (b) ... (10 Marks)
#### Module 5
Q9: (a) ... (10 Marks) OR (b) ... (10 Marks)
Q10: (a) ... (10 Marks) OR (b) ... (10 Marks)
### Answer Key
Q1: a->..., b->...
...
Q10: a->..., b->...
HOD Governance Rules to follow: ${search.hodRules || 'None'}`;
      }
      if (documentContext) {
        prompt += '\nUse ONLY the uploaded document context for topic coverage and question framing.';
      }
      break;
    case 'QUIZ':
      prompt = `Generate 10 multiple-choice questions for ${search.subject} (${search.branch}) Module 1.
STRICT SECTION ISOLATION RULES:
- Keep questions section answer-free.
- Do not reveal answers in the question statements or options.
- Provide answers only in a separate "### Answer Key" section.
- Provide explanations only in a separate "### Explanations" section.
OUTPUT FORMAT (Markdown):
### Questions
1. ...
...
### Answer Key
1. ...
...
### Explanations
1. ...
...`;
      if (documentContext) {
        prompt += '\nUse ONLY the uploaded document context. Do not introduce topics not present in the document.';
      }
      break;
    case 'DOC_ANALYZE':
      if (!search.pdfBase64) {
        throw new Error('Please upload a PDF first.');
      }
      if (!documentContext) {
        throw new Error('Could not read text from the uploaded PDF.');
      }
      prompt = `Analyze the uploaded document for ${search.subject}. Provide a summary of core topics, important formulas, and 5 likely exam questions based on this content.`;
      break;
  }

  const composedPrompt = documentContext ? `${prompt}\n\n${documentContext}` : prompt;
  const text = await complete([{ role: 'user', content: composedPrompt }], 4096);
  return { text: text || 'Could not process task.' };
};

const normalizeHistory = (history: any[]) =>
  history
    .map((item) => {
      const role = item?.role === 'assistant' || item?.role === 'system' ? item.role : 'user';
      const content =
        typeof item?.content === 'string'
          ? item.content
          : Array.isArray(item?.parts)
          ? item.parts.map((part: any) => part?.text || '').join('\n')
          : typeof item?.text === 'string'
          ? item.text
          : '';
      return content.trim() ? { role, content } : null;
    })
    .filter(Boolean) as Array<{ role: 'system' | 'assistant' | 'user'; content: string }>;

export const chatWithExpert = async (message: string, history: any[], search: SearchState): Promise<{ text: string }> => {
  const systemInstruction = `You are MITM EduOs AI, a world-class engineering professor specialized in the VTU curriculum.
Current context: Branch: ${search.branch}, Sem: ${search.semester}, Scheme: ${search.scheme}.

CRITICAL OUTPUT RULES:
1. STRUCTURE: Always use Markdown. Use '###' for section headers, bolding for key terms, and bullet points for lists.
2. TECHNICAL DEPTH: Provide rigorous engineering explanations.
3. NUMERICALS: If a student asks for a problem, solve it step-by-step with LaTeX formatting (e.g., $$E = mc^2$$).
4. SUMMARY TABLES: Use Markdown tables when comparing concepts or technologies.
5. EXAM FOCUS: Highlight concepts frequently asked in VTU examinations.
6. CLARITY: Keep the tone professional, encouraging, and academic.`;

  const messages: Array<{ role: 'system' | 'assistant' | 'user'; content: string }> = [
    { role: 'system', content: systemInstruction },
    ...normalizeHistory(history),
    { role: 'user', content: message }
  ];

  const text = await complete(messages, 2048);
  return { text: text || 'The expert terminal is currently recalibrating.' };
};
