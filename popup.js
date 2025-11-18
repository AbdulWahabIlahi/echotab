// popup.js - Fixed with direct DB check on open + real-time updates
document.addEventListener('DOMContentLoaded', () => {
  const openChatBtn = document.getElementById('openChatBtn');
  const statusEl = document.getElementById('status');

  // Open IndexedDB and get the actual page count
  async function updatePageCount() {
    try {
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open('EchoTabDB', 5); // Match background.js version
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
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

      // Check if store exists
      if (!db.objectStoreNames.contains('echoTabDB')) {
        statusEl.textContent = '📚 0 pages saved';
        db.close();
        return;
      }

      const tx = db.transaction('echoTabDB', 'readonly');
      const store = tx.objectStore('echoTabDB');

      // Get unique parent IDs (each page has a unique parentId)
      const getAllReq = store.getAll();
      
      getAllReq.onsuccess = () => {
        const records = getAllReq.result;
        // Count unique parentIds (each page has multiple chunks with same parentId)
        const uniquePages = new Set(records.map(r => r.parentId));
        const count = uniquePages.size;
        statusEl.textContent = `📚 ${count} page${count !== 1 ? 's' : ''} saved`;
      };

      getAllReq.onerror = () => {
        console.error('Failed to count pages:', getAllReq.error);
        statusEl.textContent = '📚 0 pages saved';
      };

      tx.oncomplete = () => db.close();

    } catch (err) {
      console.error('Failed to read IndexedDB:', err);
      statusEl.textContent = '📚 0 pages saved';
    }
  }

  // Update count immediately when popup opens
  updatePageCount();

  // Open chat in new tab
  openChatBtn.addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('chat.html') });
  });

  // Listen for updates while popup is open (real-time updates)
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.action === 'pageSaved') {
      updatePageCount(); // re-read DB and update count
    }
  });
});
