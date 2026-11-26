export type JobStatus = "queued" | "running" | "done" | "error";

export type OutputFormat = "markdown" | "plain" | "html" | "bbcode" | "wiki";

export type Provider = "groq" | "mistral";

export interface KeywordItem {
  keyword: string;
  url?: string;
}

export interface Job {
  id: string;
  titleIndex: number;
  promptIndex: number;
  status: JobStatus;
  error?: string;
}

export interface Article {
  id: string;
  title: string;
  keyword: string;
  url?: string;
  promptUsed: string;
  content: string;
  generatedAt: number;
}

export interface GeneratedTitle {
  keyword: string;
  url?: string;
  title: string;
  selected: boolean;
}

export interface AppState {
  provider: Provider;
  language: string;              // output language
  outputFormat: OutputFormat;    // article heading format
  keywords: string[];
  keywordItems: KeywordItem[];
  exactMatchLink: boolean;
  prompts: string[];
  selectedPromptIndices: number[];
  totalArticles: number;
  generatedTitles: GeneratedTitle[];
  generationJobs: Job[];
  articles: Article[];
  targetWordCount: string;
}

export type AppAction =
  | { type: "SET_PROVIDER"; payload: Provider }
  | { type: "SET_LANGUAGE"; payload: string }
  | { type: "SET_OUTPUT_FORMAT"; payload: OutputFormat }
  | { type: "SET_KEYWORDS"; payload: string[] }
  | { type: "SET_KEYWORD_ITEMS"; payload: KeywordItem[] }
  | { type: "SET_EXACT_MATCH_LINK"; payload: boolean }
  | { type: "SET_PROMPTS"; payload: string[] }
  | { type: "SET_SELECTED_PROMPT_INDICES"; payload: number[] }
  | { type: "SET_TOTAL_ARTICLES"; payload: number }
  | { type: "SET_GENERATED_TITLES"; payload: GeneratedTitle[] }
  | { type: "TOGGLE_TITLE_SELECTION"; payload: number }
  | { type: "SELECT_ALL_TITLES"; payload: boolean }
  | { type: "EDIT_TITLE"; payload: { index: number; newTitle: string } }
  | { type: "INIT_GENERATION_JOBS"; payload: Job[] }
  | { type: "UPDATE_JOB"; payload: { id: string; status: JobStatus; error?: string } }
  | { type: "ADD_ARTICLE"; payload: Article }
  | { type: "SET_TARGET_WORD_COUNT"; payload: string }
  | { type: "RESET_BATCH" };
