class IndexedDB {
    constructor() {
        this._init();
    }

    /**
     * Initializes the IndexedDB database for storing reader settings.
     * Creates a database named 'manga-native-database' with a 'settings' object store.
     * @private
     */
    _init() {
        const name = 'manga-native-database';
        const version = 2; // NOT float number
        const request = indexedDB.open(name, version);
        request.onsuccess = event => {
            this.db = event.target.result;
            this.db.onversionchange = _ => {
                Notifier.loading();
                this.db.close();
                console.warn(...Badge.args(badges.IndexedDB), 'Reloading...');
                location.reload();
            }
        };
        request.onblocked = event => console.error(...Badge.args(badges.IndexedDB), 'Open failed:', event.target.error);
        request.onerror = event => console.error(...Badge.args(badges.IndexedDB), 'Open failed:', event.target.error);
        request.onupgradeneeded = event => {
            console.info(...Badge.args(badges.IndexedDB), 'Upgrade needed.');
            this.db = event.target.result;
            const name = 'settings';
            if (this.db.objectStoreNames.contains(name)) this.db.deleteObjectStore(name);
            try {
                const store = this.db.createObjectStore(name, { keyPath: 'id', autoIncrement: true });
                store.createIndex('uuid', 'uuid', { unique: true });
            } catch (error) {
                console.error(...Badge.args(badges.IndexedDB), error);
            }
        };
    }

    /**
     * Wrap database request with promise.
     * @param {IDBRequest} request - Database request.
     * @returns {Promise<*>} Request result or error.
     */
    async _promise(request) {
        return new Promise((resolve, reject) => {
            request.onsuccess = _ => resolve(request.result);
            request.onerror = event => {
                console.error(...Badge.args(badges.IndexedDB), event.target.error);
                reject(event.target.error);
            }
        });
    }

    /**
     * Update current handle settings.
     * @async
     * @param {FileSystemDirectoryHandle} handle - Handle opened by File System Access API
     * @param {Object} payload - Payload with id and settings
     */
    async _write_settings(handle, payload) {
        if (handle === undefined) return;
        const uuid = await handle.getUniqueId();
        payload = { ...payload, name: handle.name, handle, uuid };

        // Write settings to IndexedDB
        const transaction = this.db.transaction('settings', 'readwrite')
        const store = transaction.objectStore('settings');
        const request = store.put(payload);
        return this._promise(request).then(console.info(...Badge.args(badges.IndexedDB), 'Settings updated.', payload));
    }

    equal(a, b) {
        const include = new Set(['offset', 'rtl', 'single', 'vertical']);
        return Object.keys(a).filter(key => include.has(key)).every((key, _) => a[key] === b[key]);
    }

    /**
     * Read current handle settings and update it if needed.
     * @async
     * @param {FileSystemDirectoryHandle} handle - Handle opened by File System Access API
     * @param {Object} settings - Controller settings
     * @param {Boolean} readonly - Do not update database even if payload differs from database
     * @returns {Promise<Object>} Promise of settings
     */
    async update_settings(handle, settings, readonly = false) {
        if (handle === undefined) return;
        const uuid = await handle.getUniqueId();
        let payload = { ...settings, name: handle.name, handle, uuid };

        // Load settings from IndexedDB
        // Request uuid by index
        const index = this.db.transaction('settings', 'readonly').objectStore('settings').index('uuid');
        const result = await this._promise(index.get(uuid));
        if (result) {
            if (this.equal(payload, result) || readonly) return result;
            payload = { ...result, ...payload };
            this._write_settings(handle, payload);
            return payload;
        }

        // If uuid has changed, iterate all records and check entry
        const store = this.db.transaction('settings', 'readonly').objectStore('settings');
        const records = await this._promise(store.getAll());
        for (const record of records) {
            if (await handle.isSameEntry(record.handle)) {
                payload = { ...record, ...payload };
                if (readonly) payload = { ...record, name: handle.name, handle, uuid };
                this._write_settings(handle, payload);
                return payload;
            }
        };

        // If current handle is not in database, save its settings.
        this._write_settings(handle, payload);
        return payload;
    }
}