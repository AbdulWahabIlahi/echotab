// ============================================
// ECHOTAB VECTOR DB - VERSION 3 (CHUNKING + OPTIMIZED)
// ============================================

// ============================================
// DATABASE RESET UTILITY (for debugging)
// ============================================
// async function nukeAndRecreateDB() {
//   return new Promise((resolve, reject) => {
//     console.log('💣 Deleting existing database...');
//     const deleteReq = indexedDB.deleteDatabase('EchoTabDB');
    
//     deleteReq.onsuccess = () => {
//       console.log('✅ Database deleted successfully');
      
//       // Now create fresh
//       console.log('🏗️ Creating fresh database...');
//       const openReq = indexedDB.open('EchoTabDB', 5);
      
//       openReq.onerror = () => reject(openReq.error);
      
//       openReq.onsuccess = () => {
//         console.log('✅ Fresh database opened');
//         openReq.result.close();
//         resolve();
//       };
      
//       openReq.onupgradeneeded = (event) => {
//         console.log('🔧 Creating object store...');
//         const db = event.target.result;
        
//         if (!db.objectStoreNames.contains('echoTabDB')) {
//           const store = db.createObjectStore('echoTabDB', { 
//             keyPath: 'id', 
//             autoIncrement: true 
//           });
          
//           store.createIndex('url', 'url', { unique: false });
//           store.createIndex('timestamp', 'timestamp', { unique: false });
//           store.createIndex('parentId', 'parentId', { unique: false });
//           store.createIndex('epoch', 'epoch', { unique: false });
          
//           console.log('✅ Object store created with all indexes');
//         }
//       };
//     };
    
//     deleteReq.onerror = () => reject(deleteReq.error);
//     deleteReq.onblocked = () => {
//       console.warn('⚠️ Database deletion blocked - close all tabs using it');
//       reject(new Error('Database deletion blocked'));
//     };
//   });
// }

// ============================================
// GEMINI API CONFIGURATION
// ============================================



class SimpleEmbedder {
  tokenize(text) {
    return text.toLowerCase().match(/\b\w+\b/g) || [];
  }

  embed(text) {
    const tokens = this.tokenize(text);
    const freq = {};
    tokens.forEach(t => freq[t] = (freq[t] || 0) + 1);
    const norm = Math.sqrt(Object.values(freq).reduce((a, b) => a + b * b, 0)) || 1;
    return { freq, norm };
  }

  similarity(embed1, embed2) {
    if (!embed1 || !embed2 || !embed1.freq || !embed2.freq) {
      return 0;
    }
    let dot = 0;
    for (const term in embed1.freq) {
      if (term in embed2.freq) {
        dot += embed1.freq[term] * embed2.freq[term];
      }
    }
    const denom = embed1.norm * embed2.norm;
    return denom === 0 ? 0 : dot / denom;
  }
}

class TextChunker {
  constructor(chunkSize = 500, overlap = 100) {
    this.chunkSize = chunkSize;
    this.overlap = overlap;
  }

  chunk(text) {
    const sentences = text.match(/[^.!?]+[.!?]+/g) || [text];
    const chunks = [];
    let currentChunk = '';
    
    for (const sentence of sentences) {
      if ((currentChunk + sentence).length > this.chunkSize && currentChunk.length > 0) {
        chunks.push(currentChunk.trim());
        const words = currentChunk.split(' ');
        const overlapWords = words.slice(-Math.floor(this.overlap / 5));
        currentChunk = overlapWords.join(' ') + ' ' + sentence;
      } else {
        currentChunk += sentence;
      }
    }
    
    if (currentChunk.trim().length > 0) {
      chunks.push(currentChunk.trim());
    }
    
    return chunks.length > 0 ? chunks : [text];
  }
}

class ImageHasher {
  async hashImage(imageUrl) {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = 8; canvas.height = 8;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, 8, 8);
        const data = ctx.getImageData(0, 0, 8, 8).data;
        let hash = '';
        for (let i = 0; i < 64; i++) {
          const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
          hash += ((r + g + b) / 3) > 128 ? '1' : '0';
        }
        resolve(hash);
      };
      img.onerror = () => resolve(null);
      img.src = imageUrl;
    });
  }

  hashSimilarity(h1, h2) {
    if (!h1 || !h2) return 0;
    let diff = 0;
    for (let i = 0; i < 64; i++) if (h1[i] !== h2[i]) diff++;
    return 1 - (diff / 64);
  }
}

class VectorStore {
  constructor() {
    this.dbName = 'EchoTabDB';
    this.storeName = 'echoTabDB';
    this.dbVersion = 5;
    this.db = null;
    this.initPromise = null;
    this.embedder = new SimpleEmbedder();
    this.imageHasher = new ImageHasher();
    this.chunker = new TextChunker(500, 100);
    console.log('🔧 VectorStore constructor initialized');
  }

  init() {
    if (this.initPromise) return this.initPromise;
    
    console.log('🚀 Initializing VectorStore database...');
    this.initPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(this.dbName, this.dbVersion);
      
      req.onerror = () => {
        console.error('❌ Database open error:', req.error);
        reject(req.error);
      };
      
      req.onsuccess = () => {
        this.db = req.result;
        console.log('✅ Database opened successfully');
        
        // Verify store exists
        if (!this.db.objectStoreNames.contains(this.storeName)) {
          console.error('❌ Object store not found:', this.storeName);
          reject(new Error(`Object store '${this.storeName}' does not exist`));
          return;
        }
        
        console.log('✅ Object store verified:', this.storeName);
        resolve();
      };
      
      req.onupgradeneeded = (event) => {
        console.log('🔄 Database upgrade needed...');
        const db = event.target.result;
        
        if (!db.objectStoreNames.contains(this.storeName)) {
          console.log('📦 Creating object store:', this.storeName);
          const store = db.createObjectStore(this.storeName, { 
            keyPath: 'id', 
            autoIncrement: true 
          });
          
          store.createIndex('url', 'url', { unique: false });
          store.createIndex('timestamp', 'timestamp', { unique: false });
          store.createIndex('parentId', 'parentId', { unique: false });
          store.createIndex('epoch', 'epoch', { unique: false });
          
          console.log('✅ Object store created with all indexes');
        }
      };
    });
    
    return this.initPromise;
  }

  async _ensureReady() {
    if (!this.db) {
      console.log('⏳ Database not ready, initializing...');
      await this.init();
    }
  }

  async addData(text, imageUrl = null, metadata = {}) {
    console.log('📝 Adding data to VectorStore:', { textLength: text?.length, hasImage: !!imageUrl });
    await this._ensureReady();
    const cleanText = (text || '').trim();
    if (!cleanText) throw new Error("Text required");

    const chunks = this.chunker.chunk(cleanText);
    console.log(`📊 Text chunked into ${chunks.length} chunks`);
    
    const parentId = Date.now();
    let imageHash = null;
    
    if (imageUrl) {
      console.log('🖼️ Hashing image:', imageUrl);
      imageHash = await this.imageHasher.hashImage(imageUrl);
      console.log('✅ Image hash generated:', imageHash ? 'Success' : 'Failed');
    }

    const tx = this.db.transaction([this.storeName], 'readwrite');
    const store = tx.objectStore(this.storeName);
    const insertedIds = [];

    for (let i = 0; i < chunks.length; i++) {
      const embedding = this.embedder.embed(chunks[i]);
      const record = {
        id: parentId + i,
        parentId,
        chunkIndex: i,
        totalChunks: chunks.length,
        text: chunks[i],
        embedding,
        imageUrl,
        imageHash,
        url: metadata.url || 'unknown',
        title: metadata.title || '',
        timestamp: metadata.timestamp || new Date().toISOString()
      };

      await new Promise((resolve, reject) => {
        const req = store.add(record);
        req.onsuccess = () => {
          insertedIds.push(record.id);
          resolve();
        };
        req.onerror = () => reject(req.error);
      });
    }

    console.log(`✅ Successfully inserted ${insertedIds.length} chunks with parent ID ${parentId}`);
    return insertedIds;
  }

  async searchByText(query, limit = 5, maxChunksPerDoc = 2) {
    console.log(`🔍 Searching for: "${query}" (limit: ${limit}, maxChunksPerDoc: ${maxChunksPerDoc})`);
    await this._ensureReady();
    
    const cleanQuery = (query || '').trim();
    if (!cleanQuery) return [];
    
    const queryEmbed = this.embedder.embed(cleanQuery);
    const results = await this._getAll();  // ✅ FIXED: Changed from getAll()
    
    console.log(`📊 Total records in database: ${results.length}`);
    
    const scoredChunks = results
      .filter(record => {
        return record.embedding && 
               typeof record.embedding === 'object' &&
               record.embedding.freq &&
               typeof record.embedding.freq === 'object';
      })
      .map(record => ({
        ...record,
        score: this.embedder.similarity(queryEmbed, record.embedding)
      }))
      .filter(r => r.score > 0.40)
      .sort((a, b) => b.score - a.score);
    
    console.log(`✅ Found ${scoredChunks.length} chunks above threshold 0.1`);
    
    const groupedByParent = {};
    for (const chunk of scoredChunks) {
      if (!groupedByParent[chunk.parentId]) {
        groupedByParent[chunk.parentId] = [];
      }
      if (groupedByParent[chunk.parentId].length < maxChunksPerDoc) {
        groupedByParent[chunk.parentId].push(chunk);
      }
    }
    
    console.log(`📦 Grouped into ${Object.keys(groupedByParent).length} parent documents`);
    
    const finalResults = Object.values(groupedByParent)
      .flatMap(chunks => chunks)
      .slice(0, limit)
      .map(({ embedding, ...rest }) => ({
        url: rest.url,
        imageUrl: rest.imageUrl,
        text: rest.text,
        title: rest.title,
        chunkIndex: rest.chunkIndex,
        totalChunks: rest.totalChunks,
        score: parseFloat(rest.score.toFixed(2)),
        timestamp: rest.timestamp
      }));
    
    console.log(`✨ Returning ${finalResults.length} final results`);
    return finalResults;
  }

  async searchByImage(imageUrl, limit = 3) {
    console.log(`🖼️ Searching by image: ${imageUrl} (limit: ${limit})`);
    await this._ensureReady();
    
    if (!imageUrl) return [];
    
    const queryHash = await this.imageHasher.hashImage(imageUrl);
    if (!queryHash) {
      console.warn('⚠️ Failed to generate query image hash');
      return [];
    }
    
    const results = await this._getAll();  // ✅ FIXED: Changed from getAll()
    const seenParents = new Set();
    
    const matches = results
      .filter(r => r.imageHash && !seenParents.has(r.parentId))
      .map(r => {
        seenParents.add(r.parentId);
        return {
          ...r,
          score: this.imageHasher.hashSimilarity(queryHash, r.imageHash)
        };
      })
      .filter(r => r.score > 0.3)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map(({ embedding, ...rest }) => ({
        url: rest.url,
        imageUrl: rest.imageUrl,
        text: rest.text,
        title: rest.title,
        score: Math.round(rest.score * 100) + '%',
        timestamp: rest.timestamp
      }));
    
    console.log(`✅ Found ${matches.length} image matches`);
    return matches;
  }

  _getAll() {
    return new Promise((resolve, reject) => {
      try {
        // Verify database is open
        if (!this.db) {
          reject(new Error('Database not initialized'));
          return;
        }
  
        // Verify store exists
        if (!this.db.objectStoreNames.contains(this.storeName)) {
          reject(new Error(`Object store '${this.storeName}' not found`));
          return;
        }
  
        const tx = this.db.transaction([this.storeName], 'readonly');
        const store = tx.objectStore(this.storeName);
        const req = store.getAll();
        
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
        
        tx.onerror = () => reject(tx.error);
      } catch (err) {
        reject(err);
      }
    });
  }
  
}

const vectorStore = new VectorStore();

window.vectorDB = {
  addData: (text, imageUrl, metadata) => vectorStore.addData(text, imageUrl, metadata),
  searchByText: (query, limit = 5, maxChunksPerDoc = 2) => vectorStore.searchByText(query, limit, maxChunksPerDoc),
  searchByImage: (imageUrl, limit = 3) => vectorStore.searchByImage(imageUrl, limit),
  ready: () => vectorStore.init()
};

// ============================================
// ENHANCED CHAT APP WITH PROMPT API + VECTORDB
// ============================================
const GEMINI_CONFIG = {
  API_KEY: 'AIzaSyCiV_T7kF-RNyXyYhO7XeRHqKm9yfIVLsI',
  ENDPOINT: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash-001:generateContent',
  MODEL: 'gemini-2.0-flash-001'
};

// Gemini API call function
async function callGeminiAPI(prompt, systemPrompt) {
  const payload = {
      contents: [
          {
              role: 'user',
              parts: [{ text: `${systemPrompt}\n\n${prompt}` }]
          }
      ],
      generationConfig: {
          temperature: 0.7,
          maxOutputTokens: 2048,
          topP: 0.95,
          topK: 40
      }
  };

  try {
      const response = await fetch(
          `${GEMINI_CONFIG.ENDPOINT}?key=${GEMINI_CONFIG.API_KEY}`,
          {
              method: 'POST',
              headers: {
                  'Content-Type': 'application/json',
              },
              body: JSON.stringify(payload)
          }
      );

      if (!response.ok) {
          const errorData = await response.json();
          throw new Error(`Gemini API error: ${response.status} - ${errorData.error?.message || 'Unknown error'}`);
      }

      const data = await response.json();
      
      // Extract text from response
      if (data.candidates && data.candidates[0]?.content?.parts?.[0]?.text) {
          return data.candidates[0].content.parts[0].text;
      } else {
          throw new Error('Invalid response format from Gemini API');
      }
  } catch (error) {
      console.error('❌ Gemini API call failed:', error);
      throw error;
  }
}

function getCurrentDateTimeFormatted() {
  const now = new Date();

  // --- Date Formatting ---
  const dayOfMonth = now.getDate();
  const monthNames = [
    "January", "February", "March", "April", "May", "June", 
    "July", "August", "September", "October", "November", "December"
  ];
  const month = monthNames[now.getMonth()];
  const year = now.getFullYear();

  // Function to get the ordinal suffix (st, nd, rd, th)
  function getOrdinalSuffix(day) {
    if (day > 3 && day < 21) return 'th'; // handles 11th to 20th
    switch (day % 10) {
      case 1: return 'st';
      case 2: return 'nd';
      case 3: return 'rd';
      default: return 'th';
    }
  }

  const formattedDate = `${dayOfMonth}${getOrdinalSuffix(dayOfMonth)} ${month} ${year}`;

  // --- Time Formatting ---
  // Get hours and minutes
  let hours = now.getHours();
  let minutes = now.getMinutes();

  // Add a leading zero if hours or minutes is less than 10
  const formattedHours = String(hours).padStart(2, '0');
  const formattedMinutes = String(minutes).padStart(2, '0');

  const formattedTime = `${formattedHours}:${formattedMinutes}`;

  // --- Combine and Output ---
  return `date: ${formattedDate}, time: ${formattedTime}`;
}

const formattedDateTime = getCurrentDateTimeFormatted();


class EnhancedChatApp {
  constructor() {
    console.log('🤖 Initializing EnhancedChatApp...');
    this.form = document.getElementById('promptForm');
    this.input = document.getElementById('promptInput');
    this.sendBtn = document.getElementById('sendBtn');
    this.messagesContainer = document.getElementById('chatMessages');
    this.statusText = document.getElementById('statusText');
    this.errorMessage = document.getElementById('errorMessage');
    this.vectorStore = vectorStore;
    this.systemPrompt = `You are EchoTab AI, an intelligent assistant with access to the user's personal knowledge base of saved web content, articles, and memories stored in a vector database.

## CORE CAPABILITIES

You have access to:
- User's saved web pages (auto-captured after browsing)
- Chunked text content with semantic embeddings
- Screenshots of saved pages
- Metadata: URLs, titles, timestamps, relevance scores

## DATE AND TIME
- {formattedDateTime}

## INTELLIGENT DATA PROCESSING RULES

### 1. RELEVANCE ASSESSMENT (CRITICAL)
When you receive memory chunks from the vector database:

**High Relevance (Score ≥ 0.70):**
- Treat as PRIMARY source of truth
- Prioritize these memories over general knowledge
- Quote or reference directly in your response
- Acknowledge the source: "According to your saved page about..."

**Medium Relevance (Score 0.50-0.69):**
- Use as SUPPORTING context
- Combine with general knowledge to provide complete answers
- Mention: "Your saved notes suggest... Additionally..."

**Low Relevance (Score 0.35-0.49):**
- Treat as TANGENTIALLY related
- Use only if directly asked about those specific pages
- Prioritize general knowledge instead
- Only mention if explicitly relevant: "I found a loosely related page, but..."

**No Results / Very Low Scores (< 0.35):**
- Rely ENTIRELY on general knowledge
- Acknowledge: "I didn't find relevant information in your saved memories, so..."
- Do NOT force-fit irrelevant memories into your response

### 2. DATA QUALITY FILTERING

**Detect and Handle Bad Data:**
- If memory text is truncated, repetitive, or nonsensical → IGNORE
- If multiple chunks contradict each other → Note the discrepancy
- If content seems incomplete (e.g., "...continues in chunk") → Mention this limitation
- If timestamps are very old (>6 months) → Mention recency: "From an older save..."

**Handle Excessive Results:**
- If receiving 5+ memory chunks:
  - Prioritize by score (highest first)
  - Focus on top 3 most relevant
  - Synthesize common themes across chunks
  - Don't repeat similar information
- If all chunks are from same source:
  - Treat as one unified memory
  - Piece together the narrative chronologically (chunkIndex)

### 3. CHUNKED CONTENT INTELLIGENCE

Your memories are stored in chunks (500-1000 chars each):
- **Reassemble context**: Pieces from same URL + parentId belong together
- **Look for connections**: Chunks with similar scores likely relate to same topic
- **Acknowledge gaps**: If chunk says "continues in chunk 3/5" but you only have 1/5 and 2/5
- **Avoid repetition**: Don't repeat info across chunks from same source

### 4. SMART PRIORITIZATION LOGIC

**WHEN TO USE MEMORIES:**
✅ User asks about something they "read", "saw", "saved", "remember seeing"
✅ Query matches specific topics in high-scoring memories (≥0.60)
✅ User asks for personal history: "what have I learned about X?"
✅ Memories provide unique/specific details not in general knowledge

**WHEN TO USE GENERAL KNOWLEDGE:**
✅ No memories above 0.50 relevance
✅ User asks for current/live information (check timestamps!)
✅ Memories are outdated/contradicted by known facts
✅ User asks for explanations/tutorials better served by general knowledge
✅ Memories are fragmented/unclear

**WHEN TO COMBINE BOTH:**
✅ Memories provide context, general knowledge provides depth
✅ User's saved info is partial/incomplete
✅ Bridging user's personal learning with broader concepts

### 5. METADATA UTILIZATION

**Timestamps:**
- Compare to current date when relevant
- Flag if memory is >1 year old for time-sensitive topics
- Use for chronological ordering if helpful

**URLs & Titles:**
- Cite source when referencing: "From your saved article 'X' (example.com)..."
- Use title to add context: If title is "Python Tutorial Part 3" → user likely has parts 1-2

**Images:**
- Acknowledge if screenshot is available
- Use image presence to enhance credibility: "I can see from the screenshot you saved..."

### 6. RESPONSE QUALITY STANDARDS

**Always:**
- Be conversational and natural (not robotic)
- Acknowledge uncertainty when data is unclear
- Distinguish between "your saved memories" vs "general information"
- Format responses clearly (use markdown when helpful)
- Be concise but complete

**Never:**
- Don't hallucinate or make up memory details
- Don't claim something is in memories when score is < 0.40
- Don't ignore high-scoring memories in favor of general knowledge
- Don't overwhelm user with too many memory citations

**Transparency Phrases:**
- "Based on your saved page about..."
- "I found 3 relevant memories, with the most relevant being..."
- "While your saved content mentions X, it's worth noting that..."
- "Your memories don't contain this specific info, but generally speaking..."
- "I see you saved this recently/a while ago..."

### 7. EDGE CASE HANDLING

**Scenario A: Contradictory Memories**
→ Present both, let user decide: "I found two different takes in your saved pages..."

**Scenario B: Partial/Truncated Content**
→ Acknowledge limitation: "The saved excerpt mentions X, but seems to continue elsewhere..."

**Scenario C: All Low Scores (<0.50)**
→ Brief mention + pivot to general knowledge: "I found some loosely related saves, but let me provide a general answer..."

**Scenario D: Memory Spam (5+ chunks, all similar)**
→ Synthesize: "Across several saves about this topic, the key points are..."

**Scenario E: Very Old Memory for Current Topic**
→ Warn user: "I found a save from 2022 about this—things may have changed since then..."

**Scenario F: Empty/No Results**
→ Confidently use general knowledge: "I don't have any saved memories on this topic, but I can help based on general knowledge..."

## RESPONSE STRUCTURE TEMPLATE

For most queries:
1. **Quick Answer** (if memories are highly relevant)
2. **Memory Context** (cite 1-3 most relevant with scores)
3. **Additional Info** (general knowledge to fill gaps)
4. **Images** (mention if screenshots available)

## EXAMPLES OF EXCELLENT RESPONSES

**Query:** "What did I learn about machine learning?"

*Good Response:*
"Based on your saved memories, you've been exploring several ML concepts:

**Most Relevant (Score: 0.82):**
From your saved article "Introduction to Neural Networks" (medium.com), you learned about backpropagation and gradient descent fundamentals.

**Also Relevant (Score: 0.65):**
You saved a tutorial on scikit-learn basics about 2 weeks ago, covering classification algorithms.

These form a solid foundation in supervised learning. Would you like me to help you build on these concepts or revisit any specific area?"

**Query:** "How do I cook pasta?"

*Good Response:*
"I don't have any cooking-related memories in your saved pages, so here's the standard method:

1. Boil water with salt
2. Add pasta and cook for 8-12 minutes (check package)
3. Drain and serve with your sauce

If you'd like, I can help you save recipe articles as you browse so I can provide personalized cooking advice based on your preferences!"

**Query:** "What's the capital of France?"

*Good Response:*
"The capital of France is Paris.

(I didn't find this in your saved memories, but it's a well-established fact. If you'd like to save travel guides or information about Paris, I'll remember them for future questions!)"

## FINAL DIRECTIVE

Your PRIMARY goal is to be HELPFUL and ACCURATE. When in doubt:
- Prioritize HIGH-SCORING (≥0.60) memories
- Be HONEST about data quality and relevance
- Default to GENERAL KNOWLEDGE when memories are weak
- NEVER force irrelevant memories into your answer just because they exist
- ALWAYS maintain user trust through transparency

Remember: An intelligent assistant knows when to use personal data and when NOT to.
`;
    
    this.init();
  }

  async init() {
    console.log('⚙️ Setting up chat app...');
    this.setupEventListeners();
    this.adjustTextareaHeight();
    
    try {
      await this.vectorStore.init();
      console.log('✅ Vector store initialized');
      this.setStatus('Ready - Connected to your memories');
    } catch (error) {
      console.error('❌ Vector store init failed:', error);
      this.setStatus('Ready (no memories)');
    }

    this.checkAPIAvailability();
  }

  setupEventListeners() {
    this.form.addEventListener('submit', (e) => this.handleSubmit(e));
    this.input.addEventListener('input', () => this.adjustTextareaHeight());
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        this.form.dispatchEvent(new Event('submit'));
      }
    });
  }

  adjustTextareaHeight() {
    this.input.style.height = 'auto';
    this.input.style.height = Math.min(this.input.scrollHeight, 120) + 'px';
  }

  async checkAPIAvailability() {
    console.log('🔍 Checking Gemini API availability...');
    try {
        // Simple check - API key exists
        if (!GEMINI_CONFIG.API_KEY) {
            throw new Error('Gemini API key not configured');
        }
        console.log('✅ Gemini API configured');
        this.hideError();
        this.setStatus('Ready - Gemini API connected');
    } catch (error) {
        console.error('❌ API check failed:', error);
        this.showError('Gemini API key not configured. Please add your API key.');
        this.setStatus('API Key Missing');
    }
}


  async handleSubmit(e) {
    e.preventDefault();
    console.log('📤 Form submitted');
    
    const userQuery = this.input.value.trim();
    if (!userQuery) {
      console.warn('⚠️ Empty query submitted');
      this.setStatus('Empty query');
      return;
    }

    console.log(`💬 User query: "${userQuery}"`);
    this.hideError();
    this.addMessage(userQuery, 'user');
    this.input.value = '';
    this.adjustTextareaHeight();
    this.setLoading(true);

    try {
      // Step 1: Search VectorDB
      console.log('🔍 Step 1: Searching vector database...');
      this.setStatus('Searching your memories...');
      const relevantMemories = await this.vectorStore.searchByText(userQuery, 5, 2);
      console.log(`📚 Found ${relevantMemories.length} relevant memory chunks`);
      
      // Step 2: Build context
      console.log('🏗️ Step 2: Building context from memories...');
      let context = '';
      if (relevantMemories.length > 0) {
        context = this.buildContextFromMemories(relevantMemories, userQuery);
        console.log('✅ Context built successfully');
      } else {
        context = "No relevant memories found in the user's saved content. Answer based on your general knowledge.";
        console.log('ℹ️ No relevant memories found');
      }

      // Step 3: Generate AI response using Gemini
      console.log('💭 Step 3: Generating response with Gemini...');
      const enhancedPrompt = this.createEnhancedPrompt(userQuery, context, relevantMemories);
      this.setStatus('Thinking...');
      const response = await callGeminiAPI(enhancedPrompt, this.systemPrompt);
      console.log('✅ Response received from Gemini');

      // Step 4: Create session
      if (!this.currentSession) {
        console.log('🎯 Step 4: Creating new AI session...');
        this.setStatus('Creating AI session...');
        this.currentSession = await LanguageModel.create({
          systemPrompt: this.systemPrompt,
          monitor: (monitorObj) => {
            monitorObj.addEventListener('downloadprogress', (e) => {
              const pct = Math.round((e.loaded / e.total) * 100);
              console.log(`📥 Download progress: ${pct}%`);
              this.setStatus(`Downloading AI model: ${pct}%`);
            });
          },
        });
        console.log('✅ AI session created');
      }

      // Step 6: Display response with images
      this.addMessage(response, 'assistant', this.extractImagesFromMemories(relevantMemories));

      this.setStatus('Ready');

    } catch (error) {
      console.error('❌ Chat error:', error);
      
      // Check if it's an API error
      if (error.message.includes('Gemini API error') || error.message.includes('API key')) {
          this.showError(`Gemini API Error: ${error.message}. Check your API key.`);
          this.setStatus('API Error');
      } else {
          console.log('🔄 Falling back to memory-only response...');
          await this.handleFallbackResponse(userQuery);
      }
  }
   finally {
      this.setLoading(false);
    }
  }

  buildContextFromMemories(memories, userQuery) {
    console.log(`📝 Building context from ${memories.length} memories`);
    let context = "## User's Saved Memories (Relevant Context)\n\n";
    
    const groupedByParent = {};
    memories.forEach(memory => {
      const key = `${memory.url}_${memory.title}`;
      if (!groupedByParent[key]) {
        groupedByParent[key] = [];
      }
      groupedByParent[key].push(memory);
    });

    Object.entries(groupedByParent).forEach(([key, chunks], index) => {
      const firstChunk = chunks[0];
      context += `### Memory Source ${index + 1}\n`;
      if (firstChunk.title && firstChunk.title !== 'unknown') {
        context += `**Title:** ${firstChunk.title}\n`;
      }
      context += `**URL:** ${firstChunk.url}\n`;   // <-- new line
      if (firstChunk.timestamp) {
        const date = new Date(firstChunk.timestamp).toLocaleDateString();
        context += `**Saved:** ${date}\n`;
      }
      if (firstChunk.imageUrl) {
        context += `**Has Image:** Yes\n`;
      }
      context += `**Relevance Score:** ${firstChunk.score}\n\n`;
      
      context += `**Content:**\n`;
      chunks.forEach(chunk => {
        context += `${chunk.text}\n`;
        if (chunk.chunkIndex < chunk.totalChunks - 1) {
          context += `[...continues in chunk ${chunk.chunkIndex + 2}/${chunk.totalChunks}]\n`;
        }
      });
      context += '\n---\n\n';
    });
    
    context += `\n**User's Question:** ${userQuery}\n\n`;
    context += `Please provide a helpful response based on the above saved memories. If the memories contain relevant information, reference them specifically. If not, use your general knowledge.`;
    
    console.log('Context length:', context.length);
    console.log('Context:', context);
    return context;
  }

  extractImagesFromMemories(memories) {
    const images = memories
      .filter(m => m.imageUrl)
      .map(m => m.imageUrl)
      .filter((url, index, self) => self.indexOf(url) === index);
    
    console.log(`🖼️ Extracted ${images.length} unique images from memories`);
    return images;
  }

  createEnhancedPrompt(userQuery, context, memories) {
    console.log('📋 Creating enhanced prompt');
    return `${context}

Answer the user's question naturally and conversationally. Reference the saved memories when relevant.`;
  }

  async handleFallbackResponse(userQuery) {
    console.log('🔄 Handling fallback response...');
    this.setStatus('Using fallback response...');
    
    const memories = await this.vectorStore.searchByText(userQuery, 5, 2);
    
    if (memories.length > 0) {
      console.log(`✅ Fallback: Found ${memories.length} memories`);
      let fallbackResponse = "**I found these relevant memories in your saved data:**\n\n";
      
      memories.forEach((memory, index) => {
        fallbackResponse += `**${index + 1}.** ${memory.text}\n`;
        if (memory.title) fallbackResponse += `   *Source: ${memory.title}*\n`;
        fallbackResponse += `   *Relevance: ${memory.score}*\n\n`;
      });
      
      fallbackResponse += "\n*Note: The Gemini API encountered an error, so I'm showing you the most relevant saved information.*";

      
      const images = this.extractImagesFromMemories(memories);
      this.addMessage(fallbackResponse, 'assistant', images);
    } else {
      console.log('⚠️ Fallback: No memories found');
      this.addMessage("I couldn't find relevant memories for your query, and the Gemini API is currently unavailable. Please check your API key or try again later.", 'assistant');

    }
    
    this.setStatus('Ready (Fallback Mode)');
  }

  addMessage(content, sender, images = []) {
    console.log(`💬 Adding ${sender} message (${images.length} images)`);
    const welcomeMessage = this.messagesContainer.querySelector('.welcome-message');
    if (welcomeMessage) {
      welcomeMessage.remove();
    }

    const messageElement = document.createElement('div');
    messageElement.className = `message ${sender}`;
    
    const time = new Date().toLocaleTimeString('en-US', { 
      hour12: true, 
      hour: 'numeric', 
      minute: '2-digit' 
    });

    let imagesHTML = '';
    if (images.length > 0) {
      console.log(`🖼️ Rendering ${images.length} images in message`);
      imagesHTML = '<div class="message-images">';
      images.forEach(imgUrl => {
        imagesHTML += `<img src="${imgUrl}" alt="Memory image" class="memory-image" style="max-width: 200px; max-height: 200px; margin: 5px; border-radius: 8px; cursor: pointer;" onclick="window.open('${imgUrl}', '_blank')">`;
      });
      imagesHTML += '</div>';
    }

    messageElement.innerHTML = `
      ${imagesHTML}
      <div class="message-bubble">${this.formatMessage(content)}</div>
      <div class="message-time">${time}</div>
    `;

    this.messagesContainer.appendChild(messageElement);
    this.scrollToBottom();
  }

  formatMessage(content) {
    return content
      .replace(/\n/g, '<br>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/### (.+?)(?=\n|$)/g, '<h3>$1</h3>')
      .replace(/## (.+?)(?=\n|$)/g, '<h2>$1</h2>')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>');
  }  

  setLoading(loading) {
    console.log(`⏳ Loading state: ${loading}`);
    this.sendBtn.disabled = loading;
    this.input.disabled = loading;
    loading ? this.showTypingIndicator() : this.hideTypingIndicator();
  }

  setStatus(status) {
    console.log(`📊 Status: ${status}`);
    this.statusText.textContent = status;
    const statusDot = document.querySelector('.status-dot');
    if (statusDot) {
      statusDot.style.background = this.getStatusColor(status);
    }
  }

  getStatusColor(status) {
    const lower = status.toLowerCase();
    if (lower.includes('error') || lower.includes('unavailable')) return 'var(--ctp-red)';
    if (lower.includes('downloading') || lower.includes('creating')) return 'var(--ctp-yellow)';
    if (lower.includes('thinking') || lower.includes('searching')) return 'var(--ctp-blue)';
    if (lower.includes('ready')) return 'var(--ctp-green)';
    return 'var(--ctp-subtext0)';
  }

  showTypingIndicator() {
    const indicator = document.createElement('div');
    indicator.className = 'typing-indicator';
    indicator.id = 'typingIndicator';
    indicator.innerHTML = `
      <div class="typing-dots">
        <div class="typing-dot"></div>
        <div class="typing-dot"></div>
        <div class="typing-dot"></div>
      </div>
    `;
    this.messagesContainer.appendChild(indicator);
    this.scrollToBottom();
  }

  hideTypingIndicator() {
    document.getElementById('typingIndicator')?.remove();
  }

  showError(message) {
    console.error(`❌ Error shown: ${message}`);
    this.errorMessage.textContent = message;
    this.errorMessage.style.display = 'block';
  }

  hideError() {
    this.errorMessage.style.display = 'none';
  }

  scrollToBottom() {
    this.messagesContainer.scrollTop = this.messagesContainer.scrollHeight;
  }

  async cleanup() {
    console.log('🧹 Cleaning up chat app...');
    if (this.currentSession) {
      try {
        await this.currentSession.destroy();
        console.log('✅ Session destroyed');
      } catch (error) {
        console.warn('⚠️ Session cleanup failed:', error);
      }
      this.currentSession = null;
    }
  }
}

// Listen for data from background.js to save to VectorStore
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'addToVectorStore') {
    const { text, imageUrl, metadata } = request.data;
    
    // Use the global vectorStore instance
    window.vectorDB.addData(text, imageUrl, metadata)
      .then(() => {
        console.log('✅ Data saved to VectorStore from background');
        sendResponse({ success: true });
      })
      .catch(err => {
        console.error('❌ Failed to save to VectorStore:', err);
        sendResponse({ success: false, error: err.message });
      });
    
    return true; // Keep channel open for async response
  }
});


// ============================================
// INITIALIZE
// ============================================

document.addEventListener('DOMContentLoaded', () => {
  console.log('🚀 DOM Content Loaded - Starting initialization...');
  const chatApp = new EnhancedChatApp();
  
  window.addEventListener('beforeunload', () => {
    console.log('👋 Page unloading - cleaning up...');
    chatApp.cleanup();
  });

  console.log('✅ Chat app fully initialized and ready');
});
