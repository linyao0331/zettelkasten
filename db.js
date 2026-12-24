// IndexedDB 的薄包裝。所有資料只存在這支手機的瀏覽器裡。
const STORES = { cards: "id", inbox: "id", sources: "id", keywords: "word", meta: "key" };
let opening;

function open() {
  return (opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open("zettelkasten", 1);
    req.onupgradeneeded = () => {
      for (const [name, keyPath] of Object.entries(STORES)) req.result.createObjectStore(name, { keyPath });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}

export async function loadAll() {
  const tx = (await open()).transaction(Object.keys(STORES));
  const out = {};
  await Promise.all(Object.keys(STORES).map((name) => new Promise((resolve, reject) => {
    const req = tx.objectStore(name).getAll();
    req.onsuccess = () => { out[name] = req.result; resolve(); };
    req.onerror = () => reject(req.error);
  })));
  return out;
}

// ops: [[store, "put" | "add" | "delete" | "clear", value], …]，全部成功或全部不寫。
export async function write(ops) {
  const tx = (await open()).transaction([...new Set(ops.map(([s]) => s))], "readwrite", { durability: "strict" });
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(tx.error);
    for (const [store, method, value] of ops) tx.objectStore(store)[method](...(method === "clear" ? [] : [value]));
  });
}
