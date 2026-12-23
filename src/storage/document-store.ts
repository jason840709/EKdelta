/* 文件儲存庫：每份文件一筆，存在 IndexedDB。

   1.3.2 把所有文件合成一個字串塞進 localStorage，上限約 5 MB；超過就整包寫不進去。
   這裡改成：
   - 每次只寫有改動的文件，存檔時間和工作區大小無關；
   - 一次存檔是一個交易，要嘛全部生效，要嘛維持原樣；
   - 不認識的文件（例如另一個視窗剛建立的）一律保留，不會順手刪掉。

   只負責資料，不碰畫面；呼叫端見 workspace.js。 */

export interface StoredDocument {
  id: string;
  name: string;
  content: string;
}

export interface Workspace {
  /** 資料格式版本，沿用 1.3.2 的 2 */
  v: number;
  /** 存檔時刻（毫秒），用來判斷哪一份副本較新 */
  savedAt: number;
  activeId: string | null;
  settings: Record<string, unknown>;
  files: StoredDocument[];
  /** 上次寫入或看到的舊格式副本指紋。對不上，表示有舊版或嵌入的網頁改過那一份 */
  legacyMark?: string;
  /** 舊格式副本是否和這次存檔一樣完整。工作區太大時裝不下，會是 false */
  legacyComplete?: boolean;
}

interface Meta extends Omit<Workspace, 'files'> {
  key: 'workspace';
  order: string[];
}

const DOCUMENTS = 'documents';
const META = 'meta';

const request = <T>(r: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

const committed = (tx: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('儲存交易被中止'));
    tx.onerror = () => reject(tx.error);
  });

export class DocumentStore {
  /** 已確認寫入的內容。只比對字串，不另存副本，所以不會多佔一倍記憶體。 */
  private saved = new Map<string, StoredDocument>();

  private readonly db: IDBDatabase;
  private constructor(db: IDBDatabase) {
    this.db = db;
    // 其他視窗要升級或清空資料庫時讓路，否則對方會一直等
    db.onversionchange = () => db.close();
  }

  static async open(name = 'ekdeta-workspace', factory: IDBFactory = indexedDB): Promise<DocumentStore> {
    const open = factory.open(name, 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore(DOCUMENTS, { keyPath: 'id' });
      open.result.createObjectStore(META, { keyPath: 'key' });
    };
    return new DocumentStore(await request(open));
  }

  async load(): Promise<Workspace | null> {
    const tx = this.db.transaction([DOCUMENTS, META], 'readonly');
    const [documents, meta] = await Promise.all([
      request(tx.objectStore(DOCUMENTS).getAll() as IDBRequest<StoredDocument[]>),
      request(tx.objectStore(META).get('workspace') as IDBRequest<Meta | undefined>),
    ]);
    if (!meta) return null;
    this.saved = new Map(documents.map((d) => [d.id, d]));
    const listed = meta.order.flatMap((id) => this.saved.get(id) ?? []);
    const known = new Set(meta.order);
    const files = [...listed, ...documents.filter((d) => !known.has(d.id))];
    const { key: _key, order: _order, ...rest } = meta;
    return { ...rest, files: files.map((d) => ({ ...d })) };
  }

  /** 完成（磁碟確認）才 resolve；失敗會 reject，資料庫維持前一次的內容。回傳實際寫了幾份文件。 */
  async save(workspace: Workspace): Promise<number> {
    const { files, ...rest } = workspace;
    const current = new Set(files.map((f) => f.id));
    const changed = files.filter((f) => {
      const old = this.saved.get(f.id);
      return !old || old.content !== f.content || old.name !== f.name;
    });
    const removed = [...this.saved.keys()].filter((id) => !current.has(id));
    const tx = this.db.transaction([DOCUMENTS, META], 'readwrite', { durability: 'strict' });
    const done = committed(tx);
    try {
      const documents = tx.objectStore(DOCUMENTS);
      for (const f of changed) documents.put({ id: f.id, name: f.name, content: f.content });
      for (const id of removed) documents.delete(id);
      // 別的視窗建立的文件不在這份順序裡；load() 會把它們接在最後，所以不必為此先讀一次全部編號
      const meta: Meta = { ...rest, key: 'workspace', order: files.map((f) => f.id) };
      tx.objectStore(META).put(meta);
      tx.commit(); // 要寫的都交出去了，直接請它落地，不必等每一筆先回報
    } catch (error) {
      done.catch(() => {}); // 真正的原因往外丟；這裡只確保前一次的內容原封不動
      tx.abort();
      throw error;
    }
    await done;
    for (const f of changed) this.saved.set(f.id, { id: f.id, name: f.name, content: f.content });
    for (const id of removed) this.saved.delete(id);
    return changed.length;
  }

  async clear(): Promise<void> {
    const tx = this.db.transaction([DOCUMENTS, META], 'readwrite', { durability: 'strict' });
    const done = committed(tx);
    tx.objectStore(DOCUMENTS).clear();
    tx.objectStore(META).clear();
    await done;
    this.saved.clear();
  }

  close(): void {
    this.db.close();
  }
}

/** 內容指紋：只用來判斷「是不是同一份」，不是安全用途。 */
export function mark(text: string | null): string {
  if (text === null) return '';
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return `${text.length}:${(h >>> 0).toString(36)}`;
}
