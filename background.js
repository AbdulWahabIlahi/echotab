
// background.js – FINAL: no dupes, no chat page, 1-hour LRU
const tabTimers = new Map();
const IDLE_TIME = 5000; // 2 s

/* ---------- 1-hour LRU duplicate guard ---------- */
const CACHE_MS = 60 * 60 * 1000;          // 1 h
const LRU_KEY  = 'lruCache';  

async function urlSeenRecently(url) {
  // read persisted LRU
  const { [LRU_KEY]: lru = {} } = await chrome.storage.local.get(LRU_KEY);
  const now = Date.now();
  const hit = lru[url] && (now - lru[url]) < CACHE_MS;

  if (hit) return true;                   // seen <1 h ago

  // update & prune
  lru[url] = now;
  // keep only last 100 entries to avoid unbounded growth
  const entries = Object.entries(lru).sort((a, b) => b[1] - a[1]);
  const trimmed = Object.fromEntries(entries.slice(0, 100));
  await chrome.storage.local.set({ [LRU_KEY]: trimmed });

  return false;
}
// const BANKING_TLDS = FINANCIAL_PATTERNS.tlds.map(tld => 
//   new RegExp(`\\${tld}$`, 'i')
// );

function isBankingSite(url) {
  try {
    const urlObj = new URL(url);
    const hostname = urlObj.hostname.toLowerCase();
    const fullPath = urlObj.href.toLowerCase();
    
    // Check 1: Banking TLDs (.bank, .banking)
    for (const tldPattern of BANKING_TLDS) {
      if (tldPattern.test(hostname)) {
        console.log('🚫 Blocked banking TLD:', hostname);
        return true;
      }
    }
    
    // Check 2: Domain name patterns
    for (const pattern of BANKING_REGEX_PATTERNS) {
      if (pattern.test(hostname)) {
        console.log('🚫 Blocked banking domain pattern:', hostname);
        return true;
      }
    }
    
    // Check 3: Path/query parameter check (e.g., example.com/netbanking)
    const sensitivePathKeywords = [
      'netbanking', 'login', 'signin', 'account', 'portal',
      'banking', 'payment', 'checkout', 'wallet', 'transfer'
    ];
    
    for (const keyword of sensitivePathKeywords) {
      if (fullPath.includes(keyword) && 
          BANKING_REGEX_PATTERNS.some(p => p.test(hostname))) {
        console.log('🚫 Blocked banking path:', fullPath);
        return true;
      }
    }
    
    return false;
    
  } catch (e) {
    console.error('Error checking banking site:', e);
    return false;
  }
}
/* ---------- banking filter (unchanged) ---------- */
const FINANCIAL_PATTERNS = {
  // Banking-specific TLDs
  tlds: [
    '.bank',
    '.banking',
    '.banque',
    '.insurances',
    '.insurance'
  ],
  
  // Banking keywords (catches 90%+ of banks worldwide)
  banking: [
    'bank', 'banc', 'banq', 'banque', 'banco', // Multi-language
    'credit', 'debit', 'card',
    'savings', 'loan', 'mortgage',
    'netbanking', 'onlinebank', 'digitalbank',
    'mbank', 'ebank', 'ibank', 'neobank'
  ],
  
  // Major Indian banks & financial institutions
  indianBanks: [
    'sbi', 'statebank', 'statebankof',
    'hdfc', 'hdfcbank',
    'icici', 'icicibank',
    'axis', 'axisbank',
    'kotak', 'kotakbank',
    'pnb', 'punjab', 'pnbindia',
    'canara', 'canarabank',
    'unionbank', 'ucobank', 'bobcard',
    'indusind', 'yesbank', 'idfcbank',
    'rbl', 'rblbank', 'dbs', 'dbsbank',
    'bandhan', 'federal', 'karur',
    'idbi', 'centralbank', 'indianbank',
    'boi', 'bankofindia', 'bob', 'bankofbaroda'
  ],
  
  // International banks
  globalBanks: [
    'chase', 'jpmorgan', 'wellsfargo', 'bofa', 'bankofamerica',
    'citi', 'citibank', 'citigroup',
    'hsbc', 'barclays', 'lloyds', 'natwest', 'santander',
    'bnp', 'paribas', 'societegenerale', 'creditagricole',
    'deutsche', 'commerzbank', 'ing', 'rabobank',
    'mizuho', 'mitsubishi', 'sumitomo', 'nomura',
    'dbs', 'ocbc', 'uob', 'maybank',
    'scotiabank', 'bmo', 'td', 'rbc', 'cibc'
  ],
  
  // Payment processors & wallets
  payments: [
    'paypal', 'stripe', 'square', 'venmo', 'cashapp',
    'paytm', 'phonepe', 'googlepay', 'gpay', 'bhim',
    'mobikwik', 'freecharge', 'amazonpay',
    'payoneer', 'skrill', 'neteller', 'wise',
    'razorpay', 'payu', 'instamojo', 'cashfree'
  ],
  
  // Investment & trading platforms
  trading: [
    'zerodha', 'upstox', 'groww', 'angelbroking', 'angel',
    'icicidirect', 'hdfcsec', 'motilal', 'sharekhan',
    'fidelity', 'schwab', 'etrade', 'tdameritrade',
    'robinhood', 'webull', 'interactive', 'ibkr',
    'trading', 'broker', 'invest', 'securities',
    'demat', 'stockbroker', 'portfolio'
  ],
  
  // Crypto & fintech
  crypto: [
    'coinbase', 'binance', 'kraken', 'crypto',
    'wazirx', 'coindcx', 'zebpay', 'unocoin',
    'blockchain', 'bitcoin', 'ethereum', 'wallet',
    'metamask', 'trustwallet', 'ledger'
  ],
  
  // Credit bureaus & financial services
  financial: [
    'cibil', 'experian', 'equifax', 'transunion',
    'creditkarma', 'creditscore',
    'lic', 'licindia', 'insurance', 'insure',
    'mutual', 'mfund', 'amc', 'asset',
    'nbfc', 'finance', 'capital', 'wealth',
    'advisory', 'financial'
  ],
  
  // Government financial portals
  government: [
    'incometax', 'gst', 'epfo', 'pfms',
    'nps', 'npscra', 'uan', 'esic',
    'irs', 'hmrc', 'revenue', 'treasury'
  ]
};
const BANKING_REGEX_PATTERNS = [];
Object.values(FINANCIAL_PATTERNS).flat().forEach(kw => {
  BANKING_REGEX_PATTERNS.push(new RegExp(`\\b${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'));
  BANKING_REGEX_PATTERNS.push(new RegExp(`${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i'));
});
const BANKING_TLDS = FINANCIAL_PATTERNS.tlds.map(tld =>
  new RegExp(`\\${tld}$`, 'i')
);
function isBankingSite(url) {
  const urlObj = new URL(url);
  const hostname = urlObj.hostname.toLowerCase();
  
  // Check TLDs
  if (BANKING_TLDS.some(tld => tld.test(hostname))) return true;
  
  // Only check critical banking keywords in domain
  const criticalBanks = ['netbanking', 'onlinebanking', ...FINANCIAL_PATTERNS.indianBanks];
  return criticalBanks.some(term => hostname.includes(term));
}

function isValidUrl(url) {
  const basic = url && !url.startsWith('chrome://') &&
    !url.startsWith('chrome-extension://') &&
    !url.includes('/chat.html');
  if (!basic) return false;
  return !isBankingSite(url);
}

/* ---------- auto-save flow ---------- */
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' && tab.url) {
    if (isValidUrl(tab.url)) resetTimer(tabId, tab); // FIXED: removed await
  }
});
chrome.tabs.onActivated.addListener(async (activeInfo) => {
  const tab = await chrome.tabs.get(activeInfo.tabId);
  if (tab.url && isValidUrl(tab.url)) resetTimer(activeInfo.tabId, tab); // FIXED: removed await
});

function resetTimer(tabId, tab) {
  if (tabTimers.has(tabId)) clearTimeout(tabTimers.get(tabId));
  const timer = setTimeout(async () => {
    if (isValidUrl(tab.url)) await autoSavePage(tabId, tab); // FIXED: removed second parameter
    tabTimers.delete(tabId);
  }, IDLE_TIME);
  tabTimers.set(tabId, timer);
}

// async function autoSavePage(tabId, tab) {
//   try {
//     if (urlSeenRecently(tab.url)) {
//       console.log(`⏭️  Skipped (seen <1h): ${tab.title}`);
//       return;
//     }
//     /* …your existing 5-min throttle + chunking logic… */
//     const pageText = extractPageContent()
//     if (!pageText || pageText.length < 50) return;
//     const screenshotUrl = await chrome.tabs.captureVisibleTab(null, {format:'jpeg', quality:70});
//     const chunks = new TextChunker(500,100).chunk(pageText);
//     const parentId = Date.now();
//     const db = await openDatabase();
//     const tx = db.transaction('memories','readwrite');
//     const store = tx.objectStore('memories');
//     for (let i=0;i<chunks.length;i++) {
//       const embedding = new SimpleEmbedder().embed(chunks[i]);
//       const record = {
//         id: parentId + i,
//         parentId: parentId,
//         chunkIndex: i,
//         totalChunks: chunks.length,
//         text: chunks[i],
//         embedding,
//         imageUrl: screenshotUrl,
//         imageHash: null,
//         url: tab.url,
//         title: tab.title,
//         timestamp: new Date().toISOString(),
//         epoch: Math.floor(Date.now() / 1000)   // ← epoch field
//       };
//       await new Promise((rs,rj)=>{ const r=store.add(record); r.onsuccess=()=>rs(); r.onerror=()=>rj(r.error); });
//     }
//     db.close();
//     console.log(`✅ Auto-saved: ${tab.title}`);
//   } catch (e) { console.error('❌ Auto-save failed:', e); }
// }

// async function autoSavePage(tabId, tab) {
//   try {
//     if (urlSeenRecently(tab.url)) {
//       console.log(`⏭️  Skipped (seen <1h): ${tab.title}`);
//       return;
//     }
//     // 5-min throttle key (keep your existing key logic)
//     const lastSaveKey = tab.url; 
//     const result = await chrome.storage.local.get([lastSaveKey]);
//     const lastSaveTime = result[lastSaveKey] || 0;
//     const now = Date.now();
//     if (now - lastSaveTime < 300000) {
//       console.log(`⏭️ Skipping: ${tab.title} (saved recently)`);
//       return;
//     }

//     console.log(`🔄 Auto-saving: ${tab.title}`);

//     // INJECT content extractor into the tab
//     const results = await chrome.scripting.executeScript({
//       target: { tabId: tabId },
//       function: extractPageContent   // runs in page context
//     });
//     const pageText = results[0]?.result;
//     if (!pageText || pageText.trim().length < 50) {
//       console.log('❌ Content too short, skipping');
//       return;
//     }

//     // screenshot
//     let screenshotUrl = '';
//     try {
//       screenshotUrl = await chrome.tabs.captureVisibleTab(null, { format: 'jpeg', quality: 70 });
//     } catch (err) {
//       console.warn('⚠️ Screenshot failed:', err);
//     }

//     // chunk & embed
//     const chunks = new TextChunker(500, 100).chunk(pageText);
//     const parentId = Date.now();
//     const db = await openDatabase();
//     const tx = db.transaction('memories', 'readwrite');
//     const store = tx.objectStore('memories');

//     for (let i = 0; i < chunks.length; i++) {
//       const embedding = new SimpleEmbedder().embed(chunks[i]);
//       const record = {
//         id: parentId + i,
//         parentId: parentId,
//         chunkIndex: i,
//         totalChunks: chunks.length,
//         text: chunks[i],
//         embedding,
//         imageUrl: screenshotUrl,
//         imageHash: null,
//         url: tab.url,
//         title: tab.title,
//         timestamp: new Date().toISOString(),
//         epoch: Math.floor(Date.now() / 1000)
//       };
//       await new Promise((rs, rj) => {
//         const req = store.add(record);
//         req.onsuccess = () => rs();
//         req.onerror = () => rj(req.error);
//       });
//     }
//     db.close();

//     // mark as saved
//     await chrome.storage.local.set({ [lastSaveKey]: now });
//     console.log(`✅ Auto-saved: ${tab.title}`);
//   } catch (e) {
//     console.error('❌ Auto-save failed:', e);
//   }
// }

async function autoSavePage(tabId, tab) {
  try {
    /* 1. 1-hour LRU de-duplication (same key for both checks) */
    if (await urlSeenRecently(tab.url)) {
      console.log(`⏭️  Skipped (seen <1h): ${tab.title}`);
      return;
    }

    /* 2. 5-minute throttle (uses the SAME key) */
    const lastSaveKey = tab.url;                 // ← canonical
    const result = await chrome.storage.local.get([lastSaveKey]);
    const lastSaveTime = result[lastSaveKey] || 0;
    if (Date.now() - lastSaveTime < 300000) {   // 5 min
      console.log(`⏭️  Skipped (saved <5m): ${tab.title}`);
      return;
    }

    console.log(`🔄 Auto-saving: ${tab.title}`);

    /* 3. Extract content */
    const results = await chrome.scripting.executeScript({
      target: { tabId: tabId },
      function: extractPageContent
    });
    const pageText = results[0]?.result;
    if (!pageText || pageText.trim().length < 50) {
      console.log('❌ Content too short, skipping');
      return;
    }

    /* 4. Screenshot */
    let screenshotUrl = '';
    try {
      screenshotUrl = await chrome.tabs.captureVisibleTab(null, { format: 'jpeg', quality: 70 });
    } catch (err) {
      console.warn('⚠️ Screenshot failed:', err);
    }

    /* 5. Chunk & embed */
    const chunks = new TextChunker(500, 100).chunk(pageText);
    const parentId = Date.now();
    const db = await openDatabase();
    const tx = db.transaction('echoTabDB', 'readwrite');
    const store = tx.objectStore('echoTabDB');

    for (let i = 0; i < chunks.length; i++) {
      const embedding = new SimpleEmbedder().embed(chunks[i]);
      const record = {
        id: parentId + i,
        parentId,
        chunkIndex: i,
        totalChunks: chunks.length,
        text: chunks[i],
        embedding,
        imageUrl: screenshotUrl,
        imageHash: null,
        url: tab.url,
        title: tab.title,
        timestamp: new Date().toISOString(),
        epoch: Math.floor(Date.now() / 1000)
      };
      await new Promise((rs, rj) => {
        const req = store.add(record);
        req.onsuccess = () => rs();
        req.onerror = () => rj(req.error);
      });
    }
    db.close();

    /* 6. Mark as saved (same key again) */
    chrome.runtime.sendMessage({action:'pageSaved', parentId});
    await chrome.storage.local.set({ [lastSaveKey]: Date.now() });
    console.log(`✅ Auto-saved: ${tab.title}`);
  } catch (e) {
    console.error('❌ Auto-save failed:', e);
  }
}

/* ---------- helpers ---------- */
async function openDatabase() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('EchoTabDB', 5);
    
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
    
    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      
      if (!db.objectStoreNames.contains('echoTabDB')) {
        const store = db.createObjectStore('echoTabDB', { 
          keyPath: 'id', 
          autoIncrement: true 
        });
        
        store.createIndex('url', 'url', { unique: false });
        store.createIndex('timestamp', 'timestamp', { unique: false });
        store.createIndex('parentId', 'parentId', { unique: false });
        store.createIndex('epoch', 'epoch', { unique: false });
      }
    };
  });
}

/* ---------- injected extractor (runs in tab) ---------- */
function extractPageContent() {
  function estimateTokens(text) {
    return (text.match(/[\w\u4e00-\u9fa5]+|[^\w\s\u4e00-\u9fa5]+/g) || []).length;
  }
  function extractReadableContent(doc = document) {
    const clone = doc.body.cloneNode(true);
    ['script','style','noscript','svg','nav','footer','header','aside','.infobox','.metadata','.navbox','.mw-references','.reference','.thumb','.gallery','.printfooter','.catlinks','.ambox','[role="navigation"]','[aria-label*="breadcrumb" i]','table','ul','ol','form','button','input','select'].forEach(sel => clone.querySelectorAll(sel).forEach(el => el.remove()));
    clone.querySelectorAll('*').forEach(el => {
      const s = window.getComputedStyle(el);
      if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.fontSize) < 8 || (el.textContent.trim().length < 10 && !el.querySelector('p, h1, h2, h3'))) el.remove();
    });
    let best = [...clone.querySelectorAll('article, main'), ...Array.from(clone.querySelectorAll('div')).filter(d => d.querySelectorAll('p').length >= 2)][0] || clone;
    const allowed = best.querySelectorAll('p, h2, h3');
    const texts = [];
    allowed.forEach(el => {
      let txt = el.textContent.trim().replace(/\[\d+\]/g, '').trim();
      if (txt.length > 20) texts.push(txt);
    });
    return texts.join('\n\n').replace(/\s+/g, ' ');
  }
  function truncateToMaxTokens(text, maxTokens = 5950) {
    let tokens = (text.match(/[\w\u4e00-\u9fa5]+|[^\w\s\u4e00-\u9fa5]+/g) || []).length;
    if (tokens <= maxTokens) return text;
    const sentences = text.match(/[^\.!\?]+[\.!\?]+/g) || [text];
    let result = '';
    for (const sent of sentences) {
      const test = result ? result + ' ' + sent : sent;
      const testTokens = (test.match(/[\w\u4e00-\u9fa5]+|[^\w\s\u4e00-\u9fa5]+/g) || []).length;
      if (testTokens > maxTokens) break;
      result = test;
    }
    if ((result.match(/[\w\u4e00-\u9fa5]+|[^\w\s\u4e00-\u9fa5]+/g) || []).length > maxTokens) {
      const words = result.split(/\s+/);
      let i = words.length;
      while (i > 0 && (words.slice(0, i).join(' ').match(/[\w\u4e00-\u9fa5]+|[^\w\s\u4e00-\u9fa5]+/g) || []).length > maxTokens) i--;
      result = words.slice(0, i).join(' ') + '...';
    }
    return result.trim();
  }
  try {
    const raw = extractReadableContent();
    return truncateToMaxTokens(raw, 5950);
  } catch (e) {
    console.error('Extraction failed:', e);
    return document.body.innerText || document.documentElement.textContent || '';
  }
}
/* ---------- minimal copies for background.js ---------- */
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
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "getActiveTab") {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs[0];
      sendResponse({ url: tab.url, title: tab.title || 'Untitled' });
    });
    return true;
  }
});