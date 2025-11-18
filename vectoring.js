export class TimeLexer {
  static patterns = [
    { re: /^today$|^tonight$/i, span: d => [0,1] },
    { re: /^yesterday$/i, span: d => [-1,0] },
    { re: /^(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+days?\s+ago$/i,
      fn: (m,d) => { 
        const n = parseInt(m[1])||{one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10}[m[1].toLowerCase()]; 
        return [-n, -n+1]; 
      }
    },
    { re: /^last\s+week$|^past\s+week$/i, span: d => [-7,0] },
    { re: /^(\d+|one|two)\s+weeks?\s+ago$/i, 
      fn: (m,d) => { 
        const w = parseInt(m[1])||{one:1,two:2}[m[1].toLowerCase()]; 
        return [-w*7, -(w-1)*7]; 
      }
    },
    // ---------- relative months ----------
    { re: /^last\s+month$|^past\s+month$/i, span: d => [-30,0] },
    // ---------- weekdays ----------
    { re: /^on\s+(mon|tues|wednes|thurs|fri|satur|sun)day$/i, fn: (m,d) => TimeLexer._weekday(d, m[1]) },
    // ---------- months ----------
    { re: /^in\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*$/i, fn: (m,d) => TimeLexer._month(d, m[1]) },
    // ---------- modifiers ----------
    { re: /^recently$|^lately$|^recent$/i, span: d => [-2,0] },
    { re: /^not\s+recently$|^older$|^old$/i, span: d => null }
  ];

  static _weekday(ref, day) {
    const map = { mon:1, tues:2, wednes:3, thurs:4, fri:5, satur:6, sun:0 };
    const target = map[day.toLowerCase()];
    const today = ref.getDay();
    let delta = target - today;
    if (delta >= 0) delta -= 7;
    return [delta, delta + 1];
  }

  static _month(ref, mon) {
    const map = { jan:0, feb:1, mar:2, apr:3, may:4, jun:5, jul:6, aug:7, sep:8, oct:9, nov:10, dec:11 };
    const m = map[mon.toLowerCase()];
    const y = ref.getFullYear();
    const start = new Date(y, m, 1);
    const end = new Date(y, m + 1, 1);
    return [
      Math.floor(start / 864e5) - Math.floor(ref / 864e5), 
      Math.floor(end / 864e5) - Math.floor(ref / 864e5)
    ];
  }

  static parse(query) {
    if (!query || typeof query !== 'string') return { window: null, cleanedQuery: query };
    const lower = query.toLowerCase().trim();
    let bestSpan = null;
    let bestMatchLen = 0;
    
    // find longest matching pattern
    for (const p of TimeLexer.patterns) {
      const m = lower.match(p.re);
      if (m && m[0].length > bestMatchLen) {
        bestMatchLen = m[0].length;
        bestSpan = p.span ? p.span(new Date()) : p.fn(m, new Date());
      }
    }
    
    // remove matched phrase from query
    let cleaned = lower;
    if (bestMatchLen) {
      const matchedPattern = TimeLexer.patterns.find(p => p.re.test(lower));
      if (matchedPattern) {
        const matched = lower.match(matchedPattern.re)[0];
        cleaned = lower.replace(new RegExp(matched, 'gi'), ' ').replace(/\s{2,}/g, ' ').trim();
      }
    }
    
    if (!cleaned) cleaned = query; // fallback
    
    // convert span [relStart, relEnd] to absolute Date window
    const window = bestSpan
      ? {
          start: new Date(Math.floor((Date.now() / 864e5 + bestSpan[0])) * 864e5),
          end: new Date(Math.floor((Date.now() / 864e5 + bestSpan[1])) * 864e5)
        }
      : null;
    
    return { window, cleanedQuery: cleaned || query };
  }
}

/* ================================================================
 * ECHOTAB VECTOR DB – TIME-AWARE + DUPLICATE-FREE
 * ================================================================ */

class SimpleEmbedder {
  constructor() {
    this.idfCache = new Map();
    this.totalDocs = 0;
    this.stopWords = new Set('the is at which on a an and or but in with to for of as by that this it'.split(' '));
  }

  tokenize(text) {
    return text.toLowerCase().match(/\b\w+\b/g) || [];
  }

  updateIDF(allTexts) {
    const df = new Map();
    this.totalDocs = allTexts.length;
    allTexts.forEach(text => {
      const tokens = new Set(this.tokenize(text));
      tokens.forEach(t => { if (!this.stopWords.has(t)) df.set(t, (df.get(t) || 0) + 1); });
    });
    df.forEach((freq, term) => this.idfCache.set(term, Math.log(this.totalDocs / freq)));
  }

  embed(text) {
    const tokens = this.tokenize(text);
    const freq = {};
    tokens.forEach(t => { if (!this.stopWords.has(t)) freq[t] = (freq[t] || 0) + 1; });
    const tfidf = {};
    let normSq = 0;
    for (const w in freq) {
      const tf = freq[w];
      const idf = this.idfCache.get(w) || 1;
      tfidf[w] = tf * idf;
      normSq += tfidf[w] * tfidf[w];
    }
    const norm = Math.sqrt(normSq) || 1;
    return { freq: tfidf, norm };
  }

  similarity(a, b) {
    if (!a || !b || !a.freq || !b.freq) return 0;
    let dot = 0;
    for (const w in a.freq) if (w in b.freq) dot += a.freq[w] * b.freq[w];
    return dot / (a.norm * b.norm || 1);
  }
}

class TextChunker {
  constructor(chunkSize = 500, overlapRatio = 0.2) {
    this.chunkSize = chunkSize;
    this.overlapRatio = overlapRatio;
  }

  chunk(text) {
    const sentences = text.match(/[^.!?]+[.!?]+/g) || [text];
    const chunks = [];
    let cur = '';
    for (const s of sentences) {
      if (cur.length + s.length > this.chunkSize && cur.length) {
        chunks.push(cur.trim());
        const words = cur.split(/\s+/);
        const overlapWords = words.slice(-Math.floor(words.length * this.overlapRatio));
        cur = overlapWords.join(' ') + ' ' + s;
      } else cur += s;
    }
    if (cur.trim().length) chunks.push(cur.trim());
    return chunks.length ? chunks : [text];
  }
}

class ImageHasher {
  async hashImage(url) {
    return new Promise(res => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = c.height = 8;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0, 8, 8);
        const d = ctx.getImageData(0, 0, 8, 8).data;
        let h = '';
        for (let i = 0; i < 64; i++) h += (d[i*4] + d[i*4+1] + d[i*4+2]) / 3 > 128 ? '1' : '0';
        res(h);
      };
      img.onerror = () => res(null);
      img.src = url;
    });
  }

  hashSimilarity(h1, h2) {
    if (!h1 || !h2) return 0;
    let diff = 0;
    for (let i = 0; i < 64; i++) if (h1[i] !== h2[i]) diff++;
    return 1 - diff / 64;
  }
}

class VectorStore {
  constructor() {
    this.dbName = 'EchoTabDB';
    this.storeName= 'echoTabDB';
    this.dbVersion= 5; // FIXED: Match other files
    this.db = null;
    this.initPromise = null;
    this.embedder = new SimpleEmbedder();
    this.imageHasher= new ImageHasher();
    this.chunker = new TextChunker(1000, 0.2);
    this.lastIdfUpdate = 0;
    this.idfUpdateInterval = 3600000; // 1 h
  }

  init() {
    if (this.initPromise) return this.initPromise;
    
    console.log('🚀 Initializing VectorStore database...');
    this.initPromise = new Promise(async (resolve, reject) => {
      try {
        // First, try to nuke and recreate (only needed once)
        // Comment this out after first successful run
        await nukeAndRecreateDB();
        
        // Now open normally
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
          console.log('🔄 Database upgrade triggered...');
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
        
        req.onblocked = () => {
          console.warn('⚠️ Database opening blocked - close other tabs');
          reject(new Error('Database blocked'));
        };
        
      } catch (err) {
        console.error('❌ Init failed:', err);
        reject(err);
      }
    });
    
    return this.initPromise;
  }
  

  async _ensureReady() { 
    if (!this.db) await this.init(); 
  }

  async addData(text, imageUrl=null, metadata={}) {
    await this._ensureReady();
    text = (text||'').trim(); 
    if (!text) throw new Error('Text required');
    
    const chunks = this.chunker.chunk(text);
    const parentId = Date.now();
    let imageHash = null;
    if (imageUrl) imageHash = await this.imageHasher.hashImage(imageUrl);
    
    await this._scheduleIdfUpdate();
    
    const tx = this.db.transaction([this.storeName],'readwrite');
    const store = tx.objectStore(this.storeName);
    const ids = [];
    
    for (let i=0; i<chunks.length; i++) {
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
        timestamp: metadata.timestamp || new Date().toISOString(),
        epoch: Math.floor(Date.now() / 1000)
      };
      await new Promise((rs,rj)=> { 
        const r=store.add(record); 
        r.onsuccess=()=>{ids.push(record.id);rs();}; 
        r.onerror=()=>rj(r.error); 
      });
    }
    return ids;
  }

  async searchByText(query, limit=5, maxChunksPerDoc=2, excludeTerms=[]) {
    await this._ensureReady();
    query = (query||'').trim(); 
    if (!query) return [];
    
    // 1. intent + clean query
    const { window: timeWindow, cleanedQuery } = TimeLexer.parse(query);
    const queryEmbed = this.embedder.embed(cleanedQuery||query);
    
    // 2. FIXED: Only apply default "recent" window if NO time intent detected
    let effectiveTimeWindow = timeWindow;
    if (!timeWindow && query.match(/recently|lately|recent/i)) {
      effectiveTimeWindow = {
        start: new Date(Date.now() - 2 * 864e5),
        end: new Date()
      };
    }
    
    // 3. pre-filter by time window (IndexedDB epoch index)
    let candidates = [];
    if (effectiveTimeWindow) {
      const range = IDBKeyRange.bound(
        Math.floor(effectiveTimeWindow.start.getTime()/1000),
        Math.floor(effectiveTimeWindow.end.getTime()/1000)
      );
      candidates = await new Promise((res,rej)=>{
        const tx = this.db.transaction([this.storeName],'readonly');
        const store = tx.objectStore(this.storeName);
        const index = store.index('epoch');
        const req = index.getAll(range);
        req.onsuccess=()=>res(req.result);
        req.onerror=()=>rej(req.error);
      });
    } else {
      candidates = await this._getAll();
    }
    
    // 4. vector similarity
    const scored = candidates
      .filter(r=>r.embedding&&r.embedding.freq&&typeof r.embedding.freq==='object')
      .map(r=>({...r, score:this.embedder.similarity(queryEmbed,r.embedding)}))
      .filter(r=>r.score>0.35)
      .sort((a,b)=>b.score-a.score);
    
    // 5. group by parent, limit chunks
    const byParent={};
    for (const ch of scored) {
      if (!byParent[ch.parentId]) byParent[ch.parentId]=[];
      if (byParent[ch.parentId].length<maxChunksPerDoc) {
        byParent[ch.parentId].push(ch);
      }
    }
    
    return Object.values(byParent)
      .flat()
      .slice(0,limit)
      .map(({embedding,...rest})=>({
        url:rest.url,
        imageUrl:rest.imageUrl,
        text:rest.text,
        title:rest.title,
        chunkIndex:rest.chunkIndex,
        totalChunks:rest.totalChunks,
        score:parseFloat(rest.score.toFixed(2)),
        timestamp:rest.timestamp
      }));
  }

  async searchByImage(imageUrl,limit=3) {
    await this._ensureReady();
    if (!imageUrl) return [];
    const hash = await this.imageHasher.hashImage(imageUrl);
    if (!hash) return [];
    const all = await this._getAll();
    const seen=new Set();
    return all
      .filter(r=>r.imageHash&&!seen.has(r.parentId))
      .map(r=>(seen.add(r.parentId),{...r,score:this.imageHasher.hashSimilarity(hash,r.imageHash)}))
      .filter(r=>r.score>0.3)
      .sort((a,b)=>b.score-a.score)
      .slice(0,limit)
      .map(({embedding,...rest})=>({
        url:rest.url,
        imageUrl:rest.imageUrl,
        text:rest.text,
        title:rest.title,
        score:Math.round(rest.score*100)+'%',
        timestamp:rest.timestamp
      }));
  }

  _getAll() {
    return new Promise((res,rej)=>{
      const tx=this.db.transaction([this.storeName],'readonly');
      const req=tx.objectStore(this.storeName).getAll();
      req.onsuccess=()=>res(req.result);
      req.onerror=()=>rej(req.error);
    });
  }

  async _scheduleIdfUpdate() {
    const now=Date.now();
    if (now-this.lastIdfUpdate>this.idfUpdateInterval) {
      const all=await this._getAll();
      if (all.length) { 
        this.embedder.updateIDF(all.map(r=>r.text)); 
        this.lastIdfUpdate=now; 
      }
    }
  }

  async refreshIDF() { 
    const all=await this._getAll(); 
    if (all.length) { 
      this.embedder.updateIDF(all.map(r=>r.text)); 
      this.lastIdfUpdate=Date.now(); 
    } 
  }
}

const vectorStore = new VectorStore();
window.vectorDB = {
  addData: (t,i,m)=>vectorStore.addData(t,i,m),
  searchByText: (q,l,mp,et)=>vectorStore.searchByText(q,l,mp,et),
  searchByImage: (u,l)=>vectorStore.searchByImage(u,l),
  refreshIDF: ()=>vectorStore.refreshIDF(),
  ready: ()=>vectorStore.init()
};
