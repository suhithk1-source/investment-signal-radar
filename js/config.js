/* Signal Radar: settings and editable lists.
   Everything in this file can be changed from the Settings tab too.
   Lists here are the defaults a first-time visitor starts with. */

window.SR_CONFIG = {
  version: "1.0",

  // How far back the live searches look, in days.
  windowDays: 120,

  // How long a fetched result is reused before the site asks the source again (minutes).
  cacheMinutes: 30,

  // While the page is open, rescan everything this often (minutes). 0 turns it off.
  autoRefreshMinutes: 60,

  // Words that describe the thesis you care about. Items that mention them rank higher.
  thesis: [
    "agent", "agents", "agentic", "inference", "llm", "language model", "rag", "retrieval",
    "embedding", "vector", "eval", "evaluation", "fine-tun", "training", "gpu", "kernel",
    "compiler", "serving", "orchestration", "mcp", "coding", "code", "devtool", "developer",
    "data infra", "database", "observability", "security", "robot", "robotics", "world model",
    "reinforcement", "rl ", "simulation", "voice", "multimodal", "open-source", "open source",
    "infrastructure", "infra", "memory", "reasoning", "small model", "on-device", "edge"
  ],

  // Top research labs. A founder who came from one of these is a talent signal.
  // A term with capital letters only matches with that exact casing (so "FAIR" does not match "fair price").
  labs: [
    { name: "OpenAI", terms: ["openai", "open ai"] },
    { name: "Google DeepMind", terms: ["deepmind", "google brain", "GDM"] },
    { name: "Anthropic", terms: ["anthropic"] },
    { name: "Meta AI / FAIR", terms: ["meta ai", "FAIR", "facebook ai", "meta superintelligence", "MSL"] },
    { name: "xAI", terms: ["xAI", "x.ai"] },
    { name: "Microsoft Research", terms: ["microsoft research", "MSR"] },
    { name: "NVIDIA Research", terms: ["nvidia research", "nvidia gear", "ex-nvidia", "former nvidia", "nvidia researcher", "nvidia researchers"] },
    { name: "Apple ML", terms: ["apple ml", "apple ai"] },
    { name: "Mistral", terms: ["mistral"] },
    { name: "Thinking Machines", terms: ["thinking machines"] },
    { name: "Stanford AI Lab", terms: ["stanford ai lab", "SAIL", "hazy research"] },
    { name: "Berkeley AI Research", terms: ["BAIR", "berkeley ai research", "sky lab", "sky computing", "rise lab"] },
    { name: "MIT CSAIL", terms: ["csail"] },
    { name: "CMU", terms: ["carnegie mellon", "CMU"] },
    { name: "Vector Institute", terms: ["vector institute"] },
    { name: "Mila", terms: ["Mila"] }
  ],

  // Accounts that belong to large companies or labs. Their projects are useful context,
  // but they are not startups, so they are hidden from the ranked list by default.
  bigOrgs: [
    "google", "google-deepmind", "deepmind", "google-research", "googleapis", "microsoft", "azure",
    "meta", "facebook", "facebookresearch", "meta-llama", "openai", "anthropics", "anthropic",
    "nvidia", "nvidia-ai", "amazon", "aws", "awslabs", "amazon-fmr", "apple", "ibm", "ibm-granite",
    "alibaba", "qwen", "alibaba-nlp", "deepseek-ai", "tencent", "tencent-hunyuan", "baidu",
    "bytedance", "bytedance-seed", "moonshotai", "zai-org", "thudm", "huggingface", "huggingfacetb",
    "mistralai", "xai-org", "stabilityai", "salesforce", "intel", "amd", "samsung", "sony",
    "allenai", "mozilla", "jetbrains", "vercel", "cloudflare", "databricks", "snowflake",
    "langchain-ai", "run-llama", "ollama", "vllm-project", "sgl-project", "pytorch", "tensorflow",
    "unslothai", "lmstudio-community", "bartowski", "mlx-community", "unsloth", "openbmb",
    "baai", "black-forest-labs", "lightricks", "stepfun-ai", "minimaxai", "inclusionai", "xiaomimimo",
    "expo", "posthog", "paddlepaddle", "huawei", "huawei-csl", "tongyilab", "xiaomi", "vercel-labs", "n8n-io",
    "davidau", "mradermacher", "thebloke", "nousresearch", "microsoftresearch", "google-gemini", "googlecloudplatform",
    "openai-community", "nvidia-nemo", "aws-samples", "azure-samples", "netflix", "uber", "airbnb", "shopify", "stripe",
    "supabase", "mongodb", "elastic", "redis", "docker", "hashicorp", "grafana", "github", "gitlab"
  ],

  // Companies that are already widely known or have raised large rounds.
  // They are hidden from the ranked list by default so the list stays early.
  famous: [
    "cursor", "anysphere", "cognition", "perplexity", "mistral", "cohere", "scale", "scale ai",
    "databricks", "hugging face", "replit", "vercel", "supabase", "langchain", "llamaindex",
    "together ai", "fireworks ai", "modal", "anyscale", "runway", "elevenlabs", "harvey",
    "glean", "sierra", "decagon", "figure", "physical intelligence", "skild", "safe superintelligence",
    "thinking machines", "reflection ai", "poolside", "magic", "character ai", "midjourney",
    "discovery loop", "mirendil", "ineffable intelligence", "humans&", "embo", "cerebras", "groq",
    "openrouter", "lovable", "bolt", "windsurf", "n8n", "dify", "crewai", "openclaw", "browser-use", "browser use", "copilotkit", "posthog", "expo", "mem0", "e2b", "letta", "cline", "continue", "langfuse", "unsloth"
  ],

  // How much each kind of signal counts (0 to 1). Adjustable in Settings.
  weights: {
    github: 0.80,     // open-source momentum
    ghorg: 0.45,      // new GitHub organizations gaining followers
    alumni: 0.70,     // builders who came from top labs
    hiring: 0.60,     // small teams hiring, especially lab alumni
    launch: 0.60,     // Show HN / Launch HN traction
    papers: 0.65,     // research turning into a company
    hf: 0.65,         // model and dataset usage on Hugging Face
    npm: 0.70,        // package downloads and download spikes
    yc: 0.50,         // accelerator batches
    grants: 0.45,     // government research grants to small companies
    people: 0.60,     // tracked lab departures and award winners
    formd: 0.70,      // SEC funding filings, often filed before the round is announced
    rounds: 0.65,     // first (pre-seed, seed) rounds and stealth launches in the news
    labnews: 0.55,    // news of lab alumni starting companies
    traffic: 0.60     // new or fast-climbing websites in the Tranco top million
  },

  // Early-stage AI investors whose names on a Form D (as a director) mark a serious round.
  // Matched against the people listed in each filing. Edit freely.
  investors: [
    "Samir Kaul", "Vinod Khosla", "Jack Altman", "Sarah Catanzaro", "Elad Gil", "Nat Friedman", "Daniel Gross",
    "Sarah Guo", "Martin Casado", "Matt Bornstein", "Bucky Moore", "Saam Motamedi", "Jerry Chen", "Seth Rosenberg",
    "Mike Volpi", "Bryan Offutt", "Mamoon Hamid", "Ilya Fushman", "Konstantine Buhler", "Pat Grady", "Sonya Huang",
    "Eric Vishria", "Peter Fenton", "Chetan Puttagunta", "Miles Grimshaw", "Anjney Midha", "Lenny Pruss",
    "Sunil Dhaliwal", "Ashu Garg", "Jaya Gupta", "Joanne Chen", "Pete Flint", "Mar Hershenson", "Pejman Nozad",
    "Rob Toews", "Jordan Jacobs", "Leigh Marie Braswell", "Lan Xuezhao", "Garry Tan", "Aaron Harris"
  ],

  // Researchers who publicly left a top lab to start something.
  // Each line names its public source. Edit, add or remove entries in Settings.
  departures: [
    { person: "Guodong Zhang", from: "xAI (co-founder)", now: "Epochal, co-founder and CEO (point-in-time internet environment for agents)", status: "Building", source: "Cosign, Nov 30 2026", url: "https://cosignwatch.substack.com/p/who-left-meta-and-google-deepmind" },
    { person: "Aakanksha Chowdhery", from: "Google DeepMind (PaLM, Gemini)", now: "Co-founder and CEO of a stealth startup", status: "Stealth", source: "Frontrun, Sep 2026", url: "https://www.frontrun.vc/blog/ex-openai-xai-deepmind-founders-building-in-stealth/" },
    { person: "Rafit Jamil", from: "OpenAI", now: "Co-founder of a stealth startup backed by a16z speedrun", status: "Stealth", source: "Frontrun, Sep 2026", url: "https://www.frontrun.vc/blog/ex-openai-xai-deepmind-founders-building-in-stealth/" },
    { person: "Sandeep Pani", from: "xAI", now: "Building something new, reported as coding agents", status: "Stealth", source: "Frontrun, Sep 2026", url: "https://www.frontrun.vc/blog/ex-openai-xai-deepmind-founders-building-in-stealth/" },
    { person: "Raman Khatri", from: "xAI", now: "Co-founder and CTO, stealth startup for data center supply chains", status: "Stealth", source: "Frontrun, Sep 2026", url: "https://www.frontrun.vc/blog/ex-openai-xai-deepmind-founders-building-in-stealth/" },
    { person: "Shubh Mittal", from: "xAI", now: "Building in stealth", status: "Stealth", source: "Frontrun, Sep 2026", url: "https://www.frontrun.vc/blog/ex-openai-xai-deepmind-founders-building-in-stealth/" },
    { person: "John Willes", from: "Vector Institute (led research with Google DeepMind)", now: "AutoInference, co-founder and CTO (C$8M pre-seed, Dec 2026)", status: "Pre-seed", source: "HPCwire, Dec 1 2026", url: "https://www.hpcwire.com/aiwire/2026/12/01/autoinference-emerges-from-stealth-with-c8m-in-pre-seed-funding/" },
    { person: "Danijar Hafner and Wilson Yan", from: "Google DeepMind", now: "Embo, robot world models ($110M seed)", status: "Already funded", source: "Cosign, Nov 30 2026", url: "https://cosignwatch.substack.com/p/who-left-meta-and-google-deepmind" }
  ],

  // Recent award and competition winners: people worth watching before they start a company.
  awards: [
    { who: "Tufa Labs", what: "1st place, ARC Prize 2026 ARC-AGI-3 Milestone #1", year: 2026, url: "https://arcprize.org/blog/arc-prize-2026-milestone-1" },
    { who: "Reki", what: "2nd place, ARC Prize 2026 ARC-AGI-3 Milestone #1", year: 2026, url: "https://arcprize.org/blog/arc-prize-2026-milestone-1" },
    { who: "Md Boktiar Mahbub Murad", what: "3rd place, ARC Prize 2026 ARC-AGI-3 Milestone #1 (\"forge\")", year: 2026, url: "https://arcprize.org/blog/arc-prize-2026-milestone-1" },
    { who: "Philippe Laban, Hiroaki Hayashi, Yingbo Zhou, Jennifer Neville", what: "ICLR 2026 Outstanding Paper: LLMs Get Lost In Multi-Turn Conversation", year: 2026, url: "https://blog.iclr.cc/2026/04/23/announcing-the-iclr-2026-outstanding-papers/" },
    { who: "Pascal Bergsträßer, Ryan Cotterell, Anthony Widjaja Lin", what: "ICLR 2026 Outstanding Paper: Transformers are Inherently Succinct", year: 2026, url: "https://blog.iclr.cc/2026/04/23/announcing-the-iclr-2026-outstanding-papers/" },
    { who: "Noah Amsel, David Persson, Christopher Musco, Robert M. Gower", what: "ICLR 2026 Honorable Mention: The Polar Express (Muon optimizer)", year: 2026, url: "https://blog.iclr.cc/2026/04/23/announcing-the-iclr-2026-outstanding-papers/" },
    { who: "Zanlin Ni, Shenzhi Wang, Yang Yue and co-authors", what: "ICML 2026 Outstanding Paper: The Flexibility Trap (diffusion language models)", year: 2026, url: "https://blog.icml.cc/2026/07/05/announcing-the-icml-2026-awards/" },
    { who: "Fan Chen, Sinho Chewi, Constantinos Daskalakis, Alexander Rakhlin", what: "ICML 2026 Outstanding Paper: High-Accuracy Sampling for Diffusion Models", year: 2026, url: "https://blog.icml.cc/2026/07/05/announcing-the-icml-2026-awards/" },
    { who: "John Xavier Morris and co-authors", what: "ICML 2026 Honorable Mention: How much can language models memorize?", year: 2026, url: "https://blog.icml.cc/2026/07/05/announcing-the-icml-2026-awards/" },
    { who: "Liwei Jiang, Yulia Tsvetkov and co-authors", what: "NeurIPS 2025 Best Paper: Artificial Hivemind", year: 2025, url: "https://news.cs.washington.edu/2026/01/22/allen-school-researchers-earn-neurips-best-paper-award-for-artificial-hivemind-effect-across-llm-open-ended-generation/" }
  ]
};
