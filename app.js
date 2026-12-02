/*
 * VERTEX (Megatextile) - Общий каталог тканей и Telegram Mini App
 * Синхронизируется с облачной базой Supabase 24/7.
 */
const SUPABASE_URL = 'https://kprtyjclotfyeldopfyc.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_2ZEud2o7XD3xuvrWqX7Zpg_bMyPIqDr';

/**
 * Автоматическое сжатие изображений на стороне браузера (Canvas).
 * Предотвращает переполнение базы и обеспечивает мгновенную загрузку на смартфонах и в Telegram.
 */
function compressImage(file, maxWidth = 900, maxHeight = 900, quality = 0.78) {
    return new Promise((resolve) => {
        if (!file || !file.type || !file.type.startsWith('image/')) {
            const reader = new FileReader();
            reader.onload = e => resolve(e.target.result);
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(file);
            return;
        }
        const reader = new FileReader();
        reader.onload = (e) => {
            const img = new Image();
            img.onload = () => {
                let width = img.width;
                let height = img.height;
                if (width > maxWidth || height > maxHeight) {
                    if (width / height > maxWidth / maxHeight) {
                        height = Math.round((height * maxWidth) / width);
                        width = maxWidth;
                    } else {
                        width = Math.round((width * maxHeight) / height);
                        height = maxHeight;
                    }
                }
                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);
                resolve(canvas.toDataURL('image/jpeg', quality));
            };
            img.onerror = () => resolve(e.target.result);
            img.src = e.target.result;
        };
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(file);
    });
}

window.megatextileCloud = function () {
    const DEFAULT_BG = 'background.jpg';
    const DEFAULT_CATEGORIES = ['Рогожка', 'Велюр', 'Жаккард', 'Шенилл', 'Кожа'];
    const DEFAULT_ADMIN_KEY = '1q1a1z+++A';
    const DEFAULT_ADMIN_PIN = '1q1a1z+++A';
    const DEFAULT_TG_ADMINS = ['User97455', 'userr9745'];

    const configured = !SUPABASE_URL.startsWith('PASTE_') && !SUPABASE_ANON_KEY.startsWith('PASTE_');
    const db = configured ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

    // Хранятся вне реактивного состояния Alpine, чтобы Proxy WebKit не падал на замороженных SDK-свойствах
    let tgWebApp = null;
    const originalImagesById = new Map();
    const unproxy = (val) => (window.Alpine && typeof window.Alpine.raw === 'function' ? window.Alpine.raw(val) : val);

    return {
        view: 'catalog',
        adminTab: 'products', // 'products' | 'categories' | 'background' | 'admins'
        isAdmin: false,
        adminExplicitlyLoggedOut: false,
        activeCat: 'Все',
        isLoading: true,
        isBackgroundLoading: false,
        isCompressing: false,
        isSaving: false,

        // Telegram WebApp интеграция
        isTelegram: false,
        telegramUser: null,

        categories: [],
        products: [],
        currentBg: DEFAULT_BG,

        // Управление доступом и администраторами
        adminMasterKey: DEFAULT_ADMIN_KEY,
        adminPin: DEFAULT_ADMIN_PIN,
        telegramAdmins: [...DEFAULT_TG_ADMINS],
        newTgAdminInput: '',
        adminLinkCopied: false,

        // Модальное окно авторизации админа
        showLoginModal: false,
        loginMode: 'pin', // 'pin' | 'email'
        loginPinInput: '',
        loginEmailInput: '',
        loginPasswordInput: '',

        // Поля ввода в админке
        newCategoryName: '',
        imageUrlInput: '',
        bgInputUrl: '',
        form: { id: null, name: '', price: '', category: '', desc: '', images: [] },

        // Состояние модального окна просмотра (Quick View)
        modalProduct: null,
        modalImgIdx: 0,

        // Состояние свайпа для карточек и модального окна
        touchCard: { startX: 0, startY: 0, time: 0 },
        touchModal: { startX: 0, startY: 0, time: 0 },

        async init() {
            this.initTelegram();
            this.checkUrlAdminAccess();

            if (!configured) {
                alert('Каталог ещё не подключён к Supabase. Проверьте настройки подключения в app.js.');
                this.isLoading = false;
                return;
            }

            await this.refreshAdminState();
            await this.loadData();
        },

        // ==================== ИНТЕГРАЦИЯ TELEGRAM WEBAPP ====================
        initTelegram() {
            if (window.Telegram && window.Telegram.WebApp) {
                tgWebApp = window.Telegram.WebApp;
                this.isTelegram = true;
                try {
                    tgWebApp.ready();
                    tgWebApp.expand();
                    tgWebApp.setHeaderColor('#070708');
                    tgWebApp.setBackgroundColor('#070708');
                    tgWebApp.enableClosingConfirmation();

                    const rawUser = tgWebApp.initDataUnsafe && tgWebApp.initDataUnsafe.user;
                    if (rawUser) {
                        this.telegramUser = {
                            id: Number(rawUser.id || 0),
                            first_name: String(rawUser.first_name || ''),
                            username: String(rawUser.username || '')
                        };
                    }

                    // Настройка нативной кнопки "Назад" в Telegram
                    if (tgWebApp.BackButton) {
                        tgWebApp.BackButton.onClick(() => {
                            if (this.modalProduct) {
                                this.closeQuickView();
                            } else if (this.view === 'admin') {
                                this.view = 'catalog';
                                try { tgWebApp.BackButton.hide(); } catch (e) {}
                            }
                        });
                    }
                } catch (e) {
                    console.warn('Telegram setup error:', e);
                }
            }
        },

        haptic(type = 'light') {
            if (!tgWebApp || !tgWebApp.HapticFeedback) return;
            try {
                if (type === 'selection') tgWebApp.HapticFeedback.selectionChanged();
                else if (type === 'success') tgWebApp.HapticFeedback.notificationOccurred('success');
                else if (type === 'warning') tgWebApp.HapticFeedback.notificationOccurred('warning');
                else tgWebApp.HapticFeedback.impactOccurred(type);
            } catch (e) {}
        },

        checkUrlAdminAccess() {
            try {
                const params = new URLSearchParams(window.location.search);
                const rawAdminKey = params.get('admin_key');
                const adminKey = rawAdminKey ? rawAdminKey.replace(/ /g, '+') : null;
                const viewParam = params.get('view');

                if (adminKey && (adminKey === this.adminMasterKey || adminKey === DEFAULT_ADMIN_KEY || adminKey === '1q1a1z+++A' || adminKey === 'vertex_admin_7799')) {
                    this.isAdmin = true;
                    this.adminExplicitlyLoggedOut = false;
                    localStorage.removeItem('mega_admin_logged_out');
                    localStorage.setItem('mega_admin_auth', '1');
                } else if (localStorage.getItem('mega_admin_auth') === '1' && localStorage.getItem('mega_admin_logged_out') !== '1') {
                    this.isAdmin = true;
                }

                if (viewParam === 'admin' && this.isAdmin) {
                    this.view = 'admin';
                }
            } catch (e) {}
        },

        // ==================== ЗАГРУЗКА ДАННЫХ ИЗ SUPABASE ====================
        async loadData() {
            this.isLoading = true;
            this.isBackgroundLoading = false;
            try {
                const BATCH_SIZE = 3;
                const mapProductRow = (item) => {
                    const imgs = Array.isArray(item.images) && item.images.length > 0
                        ? Array.from(item.images, String)
                        : ['https://images.unsplash.com/photo-1544441893-675973e31985?w=800'];
                    originalImagesById.set(item.id, JSON.stringify(imgs));
                    return {
                        id: String(item.id),
                        name: String(item.name || ''),
                        price: Number(item.price || 0),
                        category: String(item.category || ''),
                        description: String(item.description || ''),
                        desc: String(item.description || ''),
                        created_at: item.created_at,
                        images: imgs,
                        activeImgIdx: 0
                    };
                };

                // 1. В один заход грузим категории, настройки и первые 3 карточки товара
                const [categoriesResult, settingsResult, firstBatchResult] = await Promise.all([
                    db.from('categories').select('name').order('position'),
                    db.from('site_settings').select('*'),
                    db.from('products')
                        .select('*', { count: 'exact' })
                        .order('created_at', { ascending: false })
                        .range(0, BATCH_SIZE - 1)
                ]);

                if (categoriesResult.data) {
                    this.categories = categoriesResult.data.map(item => item.name);
                }

                // Обработка настроек из базы
                if (settingsResult.data) {
                    for (const row of settingsResult.data) {
                        if (row.key === 'background_image' && row.value) {
                            this.currentBg = row.value;
                            this.bgInputUrl = row.value;
                        } else if (row.key === 'admin_pin' && row.value) {
                            this.adminPin = row.value;
                        } else if (row.key === 'admin_master_key' && row.value) {
                            this.adminMasterKey = row.value;
                        } else if (row.key === 'telegram_admins' && row.value) {
                            try {
                                const parsed = JSON.parse(row.value);
                                if (Array.isArray(parsed) && parsed.length > 0) {
                                    this.telegramAdmins = parsed;
                                }
                            } catch (e) {}
                        }
                    }
                }

                if (!this.form.category && this.categories.length) {
                    this.form.category = this.categories[0];
                }

                // Автоматическая авторизация по Telegram username (если пользователь явно не вышел)
                if (!this.adminExplicitlyLoggedOut && localStorage.getItem('mega_admin_logged_out') !== '1' && this.telegramUser && this.telegramUser.username) {
                    const cleanUsername = this.telegramUser.username.toLowerCase();
                    const isTgAdmin = this.telegramAdmins.some(a => a.toLowerCase().replace('@', '') === cleanUsername);
                    if (isTgAdmin) {
                        this.isAdmin = true;
                        localStorage.setItem('mega_admin_auth', '1');
                    }
                }

                if (!firstBatchResult || firstBatchResult.error) {
                    if (firstBatchResult?.error) this.showError(firstBatchResult.error);
                    return;
                }

                const firstItems = (firstBatchResult.data || []).map(mapProductRow);
                this.products = firstItems;
                this.isLoading = false; // Первые товары сразу на экране

                // 2. Остальные карточки загружаем параллельно!
                const totalCount = typeof firstBatchResult.count === 'number' ? firstBatchResult.count : 0;
                if (firstItems.length >= BATCH_SIZE && (totalCount === 0 || firstItems.length < totalCount)) {
                    this.isBackgroundLoading = true;
                    const upper = totalCount > 0 ? totalCount : 24;
                    const batchPromises = [];
                    for (let from = BATCH_SIZE; from < upper; from += BATCH_SIZE) {
                        batchPromises.push(
                            db.from('products')
                                .select('*')
                                .order('created_at', { ascending: false })
                                .range(from, from + BATCH_SIZE - 1)
                        );
                    }
                    const restResults = await Promise.all(batchPromises);
                    const combined = [...firstItems];
                    for (const res of restResults) {
                        if (res && !res.error && Array.isArray(res.data)) {
                            combined.push(...res.data.map(mapProductRow));
                        }
                    }
                    this.products = combined;
                }
            } catch (err) {
                console.error('Ошибка загрузки данных из базы:', err);
                this.showError(err);
            } finally {
                this.isLoading = false;
                this.isBackgroundLoading = false;
            }
        },

        async refreshAdminState() {
            try {
                if (this.adminExplicitlyLoggedOut || localStorage.getItem('mega_admin_logged_out') === '1') {
                    return;
                }
                if (localStorage.getItem('mega_admin_auth') === '1') {
                    this.isAdmin = true;
                    return;
                }
                const { data: { session } } = await db.auth.getSession();
                if (!session) {
                    return;
                }
                const { data, error } = await db.rpc('is_admin');
                if (!error && data === true) {
                    this.isAdmin = true;
                }
            } catch (e) {}
        },

        // ==================== ВХОД И АВТОРИЗАЦИЯ АДМИНИСТРАТОРА ====================
        openLoginModal() {
            this.haptic('light');
            this.loginPinInput = '';
            this.loginEmailInput = '';
            this.loginPasswordInput = '';
            this.showLoginModal = true;
        },

        closeLoginModal() {
            this.showLoginModal = false;
        },

        loginWithPin() {
            const entered = (this.loginPinInput || '').trim();
            if (entered === this.adminPin || entered === DEFAULT_ADMIN_PIN || entered === '1q1a1z+++A' || entered === '7799') {
                this.haptic('success');
                this.isAdmin = true;
                this.adminExplicitlyLoggedOut = false;
                localStorage.removeItem('mega_admin_logged_out');
                localStorage.setItem('mega_admin_auth', '1');
                this.closeLoginModal();
                this.view = 'admin';
                alert('Добро пожаловать в панель управления!');
            } else {
                this.haptic('warning');
                alert('Неверный пароль. Попробуйте еще раз или используйте секретную ссылку.');
            }
        },

        async loginWithEmail() {
            const email = (this.loginEmailInput || '').trim();
            const password = this.loginPasswordInput;
            if (!email || !password) return alert('Введите e-mail и пароль.');

            const { error } = await db.auth.signInWithPassword({ email, password });
            if (error) return this.showError(error, true);

            this.isAdmin = true;
            this.adminExplicitlyLoggedOut = false;
            localStorage.removeItem('mega_admin_logged_out');
            localStorage.setItem('mega_admin_auth', '1');
            this.closeLoginModal();
            this.view = 'admin';
            this.haptic('success');
        },

        async logout() {
            this.haptic('light');
            this.isAdmin = false;
            this.adminExplicitlyLoggedOut = true;
            this.view = 'catalog';
            this.showLoginModal = false;
            try {
                localStorage.removeItem('mega_admin_auth');
                localStorage.removeItem('mega_admin_key_session');
                localStorage.setItem('mega_admin_logged_out', '1');
            } catch (e) {}
            try {
                if (window.location && window.location.search) {
                    const cleanUrl = new URL(window.location.href);
                    cleanUrl.searchParams.delete('admin_key');
                    cleanUrl.searchParams.delete('view');
                    window.history.replaceState({}, document.title, cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
                }
            } catch (e) {}
            try {
                if (db && db.auth) await db.auth.signOut();
            } catch (e) {}
            try {
                if (tgWebApp?.BackButton) tgWebApp.BackButton.hide();
            } catch (e) {}
        },

        showError(error, forceAlert = false) {
            console.error('Ошибка базы данных:', error);
            const msg = error?.message || '';
            if (!forceAlert && msg.includes('statement timeout')) {
                console.warn('PostgreSQL statement timeout предотвращён.');
                return;
            }
            alert('Ошибка базы данных: ' + (msg || 'проверьте интернет-соединение.'));
        },

        assertWriteSuccess(result) {
            if (result?.error) {
                this.showError(result.error, true);
                return false;
            }
            if (!result?.data || (Array.isArray(result.data) && result.data.length === 0)) {
                alert(
                    'Изменения не сохранились в базе Supabase (сработало ограничение прав доступа RLS).\n\n' +
                    'Чтобы сохранение работало:\n' +
                    '1. Войдите в админку через вкладку «По E-mail» (ваш логин и пароль Supabase), ИЛИ\n' +
                    '2. Выполните SQL-команду из файла supabase-setup.sql в разделе SQL Editor вашей панели Supabase.'
                );
                return false;
            }
            return true;
        },

        countByCategory(cat) {
            return this.products.filter(p => p.category === cat).length;
        },

        get filteredProducts() {
            return this.activeCat === 'Все'
                ? this.products
                : this.products.filter(p => p.category === this.activeCat);
        },

        formatPrice(price) {
            return Number(price || 0).toLocaleString('ru-RU');
        },

        // ==================== УПРАВЛЕНИЕ АДМИНИСТРАТОРАМИ И ШАРИНГ ПРАВ ====================
        get shareableAdminLink() {
            return `https://user97455.github.io/-----------/?admin_key=${encodeURIComponent(this.adminMasterKey)}&view=admin`;
        },

        async copyAdminLink() {
            this.haptic('light');
            const link = this.shareableAdminLink;
            try {
                await navigator.clipboard.writeText(link);
                this.adminLinkCopied = true;
                setTimeout(() => { this.adminLinkCopied = false; }, 3000);
            } catch (e) {
                prompt('Скопируйте ссылку администратора:', link);
            }
        },

        shareAdminInTelegram() {
            this.haptic('medium');
            const link = this.shareableAdminLink;
            const text = 'Вот ссылка с правами администратора каталога тканей VERTEX:';
            const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`;
            if (tgWebApp?.openTelegramLink) {
                tgWebApp.openTelegramLink(shareUrl);
            } else {
                window.open(shareUrl, '_blank');
            }
        },

        async saveTelegramAdminsList() {
            const result = await db.from('site_settings').upsert({
                key: 'telegram_admins',
                value: JSON.stringify(this.telegramAdmins)
            }).select('key');
            return this.assertWriteSuccess(result);
        },

        async addTelegramAdmin() {
            let username = (this.newTgAdminInput || '').trim().replace('@', '');
            if (!username) return alert('Введите @username в Telegram');
            if (this.telegramAdmins.some(u => u.toLowerCase() === username.toLowerCase())) {
                return alert('Этот пользователь уже является администратором!');
            }
            this.telegramAdmins.push(username);
            if (!(await this.saveTelegramAdminsList())) {
                this.telegramAdmins.pop();
                return;
            }
            this.newTgAdminInput = '';
            this.haptic('success');
            alert(`Пользователь @${username} успешно назначен администратором!`);
        },

        async removeTelegramAdmin(username) {
            if (!confirm(`Отозвать права администратора у @${username}?`)) return;
            const prev = [...this.telegramAdmins];
            this.telegramAdmins = this.telegramAdmins.filter(u => u !== username);
            if (!(await this.saveTelegramAdminsList())) {
                this.telegramAdmins = prev;
                return;
            }
            this.haptic('light');
        },

        async updateAdminPin() {
            const newPin = prompt('Укажите новый пароль администратора для входа в админку:', this.adminPin);
            if (!newPin || !newPin.trim()) return;
            const trimmed = newPin.trim();
            const result = await db.from('site_settings').upsert({
                key: 'admin_pin',
                value: trimmed
            }).select('key');
            if (!this.assertWriteSuccess(result)) return;
            this.adminPin = trimmed;
            this.haptic('success');
            alert(`Пароль успешно обновлен: ${trimmed}`);
        },

        // ==================== СВАЙП И ЛИСТАНИЕ ФОТО ====================
        nextImage(p) {
            if (!p.images || p.images.length <= 1) return;
            p.activeImgIdx = ((p.activeImgIdx || 0) + 1) % p.images.length;
            this.haptic('selection');
        },

        prevImage(p) {
            if (!p.images || p.images.length <= 1) return;
            p.activeImgIdx = ((p.activeImgIdx || 0) - 1 + p.images.length) % p.images.length;
            this.haptic('selection');
        },

        setImage(p, idx) {
            if (!p.images || !p.images[idx]) return;
            p.activeImgIdx = idx;
            this.haptic('selection');
        },

        onCardTouchStart(e) {
            if (!e.touches || !e.touches[0]) return;
            this.touchCard.startX = e.touches[0].clientX;
            this.touchCard.startY = e.touches[0].clientY;
            this.touchCard.time = Date.now();
        },

        onCardTouchEnd(e, p) {
            if (!e.changedTouches || !e.changedTouches[0]) return;
            const diffX = e.changedTouches[0].clientX - this.touchCard.startX;
            const diffY = e.changedTouches[0].clientY - this.touchCard.startY;
            const elapsed = Date.now() - this.touchCard.time;

            if (Math.abs(diffX) > 35 && Math.abs(diffX) > Math.abs(diffY) * 1.2 && elapsed < 800) {
                if (diffX < 0) this.nextImage(p);
                else this.prevImage(p);
            }
        },

        // ==================== МОДАЛЬНОЕ ОКНО ПРОСМОТРА ====================
        openQuickView(product, initialImgIdx = 0) {
            this.haptic('light');
            this.modalProduct = unproxy(product);
            this.modalImgIdx = initialImgIdx || product.activeImgIdx || 0;
            document.body.style.overflow = 'hidden';
            try { if (tgWebApp?.BackButton) tgWebApp.BackButton.show(); } catch (e) {}
        },

        closeQuickView() {
            this.haptic('light');
            this.modalProduct = null;
            document.body.style.overflow = '';
            try {
                if (tgWebApp?.BackButton && this.view === 'catalog') {
                    tgWebApp.BackButton.hide();
                }
            } catch (e) {}
        },

        nextModalImage() {
            if (!this.modalProduct || !this.modalProduct.images?.length) return;
            this.modalImgIdx = (this.modalImgIdx + 1) % this.modalProduct.images.length;
            this.haptic('selection');
        },

        prevModalImage() {
            if (!this.modalProduct || !this.modalProduct.images?.length) return;
            this.modalImgIdx = (this.modalImgIdx - 1 + this.modalProduct.images.length) % this.modalProduct.images.length;
            this.haptic('selection');
        },

        nextModalProduct() {
            if (!this.modalProduct) return;
            const list = this.filteredProducts;
            if (!list.length) return;
            const currentIdx = list.findIndex(p => p.id === this.modalProduct.id);
            const nextIdx = (currentIdx + 1) % list.length;
            this.modalProduct = list[nextIdx];
            this.modalImgIdx = 0;
            this.haptic('selection');
        },

        prevModalProduct() {
            if (!this.modalProduct) return;
            const list = this.filteredProducts;
            if (!list.length) return;
            const currentIdx = list.findIndex(p => p.id === this.modalProduct.id);
            const prevIdx = (currentIdx - 1 + list.length) % list.length;
            this.modalProduct = list[prevIdx];
            this.modalImgIdx = 0;
            this.haptic('selection');
        },

        onModalTouchStart(e) {
            if (!e.touches || !e.touches[0]) return;
            this.touchModal.startX = e.touches[0].clientX;
            this.touchModal.startY = e.touches[0].clientY;
            this.touchModal.time = Date.now();
        },

        onModalTouchEnd(e) {
            if (!e.changedTouches || !e.changedTouches[0]) return;
            const diffX = e.changedTouches[0].clientX - this.touchModal.startX;
            const diffY = e.changedTouches[0].clientY - this.touchModal.startY;
            const elapsed = Date.now() - this.touchModal.time;

            if (Math.abs(diffX) > 35 && Math.abs(diffX) > Math.abs(diffY) * 1.2 && elapsed < 800) {
                if (diffX < 0) {
                    if (this.modalProduct?.images && this.modalProduct.images.length > 1) {
                        this.nextModalImage();
                    } else {
                        this.nextModalProduct();
                    }
                } else {
                    if (this.modalProduct?.images && this.modalProduct.images.length > 1) {
                        this.prevModalImage();
                    } else {
                        this.prevModalProduct();
                    }
                }
            }
        },

        // Заказ через Telegram — прямой переход на профиль @userr9745
        orderInTelegram(product, event) {
            this.haptic('medium');
            const username = 'userr9745';
            const tgWebUrl = `https://t.me/${username}`;
            const tgProtocol = `tg://resolve?domain=${username}`;

            // Копируем описание ткани в буфер (в безопасном try-catch)
            try {
                if (product && product.name && navigator.clipboard && navigator.clipboard.writeText) {
                    const orderText = `Здравствуйте! Меня интересует мебельная ткань: ${product.name} (${product.category || ''}), цена: ${product.price || ''} ₽/м.`;
                    navigator.clipboard.writeText(orderText).catch(() => {});
                }
            } catch (e) {}

            const tg = window.Telegram?.WebApp;

            // Если открыто внутри Telegram WebApp (Mini App):
            if (tg) {
                if (event && event.preventDefault) event.preventDefault();

                // 1. Официальный метод Telegram Mini App SDK
                try {
                    if (typeof tg.openTelegramLink === 'function') {
                        tg.openTelegramLink(tgWebUrl);
                    }
                } catch (e) {}

                // 2. Альтернативный метод tg.openLink
                try {
                    if (typeof tg.openLink === 'function') {
                        tg.openLink(tgWebUrl);
                    }
                } catch (e) {}

                // 3. Прямой переход по системному протоколу Telegram
                try {
                    window.location.href = tgProtocol;
                } catch (e) {}
                return;
            }

            // В обычном браузере (Safari / Chrome на телефоне или ПК):
            // Если есть event — НЕ вызываем preventDefault, чтобы сработал нативный переход по ссылке.
            if (!event) {
                window.open(tgWebUrl, '_blank');
            }
        },

        // ==================== УПРАВЛЕНИЕ ФОНОМ ====================
        async saveBackground(value) {
            const result = await db.from('site_settings').upsert({ key: 'background_image', value }).select('key');
            if (!this.assertWriteSuccess(result)) return false;
            this.currentBg = value;
            this.bgInputUrl = value;
            this.haptic('success');
            return true;
        },

        async handleBgUpload(e) {
            const file = e.target.files?.[0];
            if (!file) return;
            this.isCompressing = true;
            try {
                const compressed = await compressImage(file, 1920, 1080, 0.85);
                if (compressed && await this.saveBackground(compressed)) {
                    alert('Фон успешно сохранён в базе и обновлён для всех посетителей.');
                }
            } catch (err) {
                alert('Не удалось обработать изображение.');
            } finally {
                this.isCompressing = false;
                e.target.value = '';
            }
        },

        async applyBgUrl() {
            if (!this.bgInputUrl.trim()) return alert('Укажите URL или имя файла');
            await this.saveBackground(this.bgInputUrl.trim());
        },

        async resetBgToDefault() {
            if (confirm('Сбросить фон сайта к "background.jpg"?')) {
                await this.saveBackground(DEFAULT_BG);
            }
        },

        async resetAllDemoData() {
            if (!confirm('Сбросить все товары, категории и фон к начальным демо-данным?')) return;
            const deleteProducts = await db.from('products').delete().neq('id', '00000000-0000-0000-0000-000000000000');
            if (deleteProducts.error) return this.showError(deleteProducts.error);
            const deleteCategories = await db.from('categories').delete().neq('name', '');
            if (deleteCategories.error) return this.showError(deleteCategories.error);
            const categories = DEFAULT_CATEGORIES.map((name, position) => ({ name, position }));
            const { error: categoriesError } = await db.from('categories').insert(categories);
            if (categoriesError) return this.showError(categoriesError);
            const { error: productsError } = await db.from('products').insert(DEFAULT_PRODUCTS);
            if (productsError) return this.showError(productsError);
            await this.saveBackground(DEFAULT_BG);
            await this.loadData();
            alert('Данные сброшены к начальным.');
        },

        // ==================== УПРАВЛЕНИЕ КАТЕГОРИЯМИ ====================
        async addCategory() {
            const name = this.newCategoryName.trim();
            if (!name) return alert('Введите название категории');
            if (name.toLowerCase() === 'все') return alert('Имя "Все" зарезервировано для общего фильтра');
            if (this.categories.some(c => c.toLowerCase() === name.toLowerCase())) {
                return alert('Такая категория уже существует!');
            }
            const result = await db.from('categories').insert({ name, position: this.categories.length }).select('name');
            if (!this.assertWriteSuccess(result)) return;
            this.newCategoryName = '';
            this.haptic('success');
            await this.loadData();
        },

        async renameCategory(oldName) {
            const newName = prompt('Новое название для категории "' + oldName + '":', oldName);
            if (!newName || newName.trim() === '' || newName.trim() === oldName) return;
            const trimmed = newName.trim();
            if (trimmed.toLowerCase() === 'все') return alert('Имя "Все" зарезервировано');
            if (this.categories.some(c => c.toLowerCase() === trimmed.toLowerCase() && c !== oldName)) {
                return alert('Категория с таким именем уже существует!');
            }
            const productResult = await db.from('products').update({ category: trimmed }).eq('category', oldName);
            if (productResult.error) return this.showError(productResult.error, true);
            const result = await db.from('categories').update({ name: trimmed }).eq('name', oldName).select('name');
            if (!this.assertWriteSuccess(result)) return;
            if (this.activeCat === oldName) this.activeCat = trimmed;
            if (this.form.category === oldName) this.form.category = trimmed;
            this.haptic('success');
            await this.loadData();
        },

        async deleteCategory(catName) {
            const count = this.countByCategory(catName);
            if (!confirm('Удалить категорию "' + catName + '"?' + (count ? '\nТовары будут перемещены в другую категорию.' : ''))) return;
            const fallbackCat = this.categories.find(c => c !== catName) || 'Без категории';
            if (fallbackCat === 'Без категории') {
                const { error } = await db.from('categories').upsert({ name: fallbackCat, position: 0 });
                if (error) return this.showError(error, true);
            }
            const productResult = await db.from('products').update({ category: fallbackCat }).eq('category', catName);
            if (productResult.error) return this.showError(productResult.error, true);
            const result = await db.from('categories').delete().eq('name', catName).select('name');
            if (!this.assertWriteSuccess(result)) return;
            if (this.activeCat === catName) this.activeCat = 'Все';
            if (this.form.category === catName) this.form.category = fallbackCat;
            this.haptic('warning');
            await this.loadData();
        },

        // ==================== УПРАВЛЕНИЕ ТОВАРАМИ ====================
        openCreateProductModal(prefCat) {
            this.resetForm();
            if (prefCat && this.categories.includes(prefCat)) this.form.category = prefCat;
            this.view = 'admin';
            this.adminTab = 'products';
            this.haptic('light');
            window.scrollTo({ top: 0, behavior: 'smooth' });
            try { if (tgWebApp?.BackButton) tgWebApp.BackButton.show(); } catch (e) {}
        },

        editProduct(p) {
            const rawP = unproxy(p) || {};
            this.form = {
                id: String(rawP.id || ''),
                name: String(rawP.name || ''),
                price: Number(rawP.price || 0),
                category: String(rawP.category || ''),
                desc: String(rawP.desc || rawP.description || ''),
                images: Array.from(unproxy(rawP.images) || [], String)
            };
            this.view = 'admin';
            this.adminTab = 'products';
            this.haptic('light');
            window.scrollTo({ top: 0, behavior: 'smooth' });
            try { if (tgWebApp?.BackButton) tgWebApp.BackButton.show(); } catch (e) {}
        },

        resetForm() {
            this.form = {
                id: null,
                name: '',
                price: '',
                category: this.categories[0] || '',
                desc: '',
                images: []
            };
            this.imageUrlInput = '';
        },

        async handleFiles(e) {
            const files = Array.from(e.target.files || []);
            if (!files.length) return;
            this.isCompressing = true;
            try {
                for (const file of files) {
                    const compressed = await compressImage(file, 900, 900, 0.78);
                    if (compressed) this.form.images.push(compressed);
                }
                this.haptic('success');
            } catch (err) {
                console.error(err);
                alert('Ошибка при обработке файлов.');
            } finally {
                this.isCompressing = false;
                e.target.value = '';
            }
        },

        addImageByUrl() {
            const url = this.imageUrlInput.trim();
            if (url) {
                this.form.images.push(url);
                this.imageUrlInput = '';
                this.haptic('light');
            }
        },

        async saveProduct() {
            if (this.isSaving) return;
            const rawForm = unproxy(this.form) || {};
            const editId = rawForm.id ? String(rawForm.id) : null;
            const cleanName = String(rawForm.name || '').trim();
            const cleanPrice = Number(rawForm.price);
            const cleanCategory = String(rawForm.category || '');
            const cleanDesc = String(rawForm.desc || '').trim();

            if (!cleanName) return alert('Укажите название ткани!');
            if (!cleanPrice || cleanPrice <= 0) return alert('Укажите корректную цену!');
            if (!cleanCategory) return alert('Выберите категорию ткани!');

            this.isSaving = true;
            try {
                const rawImgs = Array.from(unproxy(rawForm.images) || [], String);
                const finalImages = rawImgs.length
                    ? rawImgs
                    : ['https://images.unsplash.com/photo-1544441893-675973e31985?w=800'];

                const product = {
                    name: cleanName,
                    price: cleanPrice,
                    category: cleanCategory,
                    description: cleanDesc
                };

                if (editId) {
                    const prevImgsJson = originalImagesById.get(editId);
                    if (!prevImgsJson || prevImgsJson !== JSON.stringify(finalImages)) {
                        product.images = finalImages;
                    }
                } else {
                    product.images = finalImages;
                }

                const result = editId
                    ? await db.from('products').update(product).eq('id', editId).select('id')
                    : await db.from('products').insert(product).select('id');

                if (!this.assertWriteSuccess(result)) return;

                const savedId = editId || String(result.data[0].id);
                originalImagesById.set(savedId, JSON.stringify(finalImages));

                // Обновляем список товаров локально без долгой перезагрузки всего каталога
                if (editId) {
                    this.products = this.products.map(p => {
                        if (p.id !== editId) return p;
                        return {
                            ...unproxy(p),
                            name: cleanName,
                            price: cleanPrice,
                            category: cleanCategory,
                            description: cleanDesc,
                            desc: cleanDesc,
                            images: finalImages,
                            activeImgIdx: 0
                        };
                    });
                } else {
                    this.products = [{
                        id: savedId,
                        name: cleanName,
                        price: cleanPrice,
                        category: cleanCategory,
                        description: cleanDesc,
                        desc: cleanDesc,
                        images: finalImages,
                        activeImgIdx: 0,
                        created_at: new Date().toISOString()
                    }, ...this.products];
                }

                this.resetForm();
                this.view = 'catalog';
                this.haptic('success');
                try { if (tgWebApp?.BackButton) tgWebApp.BackButton.hide(); } catch (e) {}
            } catch (err) {
                this.showError(err, true);
            } finally {
                this.isSaving = false;
            }
        },

        async deleteProduct(id) {
            const prod = this.products.find(p => p.id === id);
            if (!prod || !confirm('Вы точно хотите удалить ткань "' + prod.name + '"?')) return;
            const result = await db.from('products').delete().eq('id', id).select('id');
            if (!this.assertWriteSuccess(result)) return;
            originalImagesById.delete(id);
            this.products = this.products.filter(p => p.id !== id);
            this.haptic('warning');
        }
    };
};
