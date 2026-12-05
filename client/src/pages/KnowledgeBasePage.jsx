import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../supabaseClient';
import { useAuth } from '../context/AuthContext';
import leadflowService from '../services/leadflowService';
import { getActiveOrganizationId } from '../utils/organization';
import {
    BookOpen, Search, Plus, Loader2, X, FileText,
    Edit3, Trash2, CheckCircle, AlertCircle,
    Upload, FileUp, Eye, AlertTriangle
} from 'lucide-react';

const KB_MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const ALLOWED_UPLOAD_EXTENSIONS = ['.pdf', '.docx', '.xlsx', '.csv', '.txt', '.md'];

function formatFileSize(bytes) {
    if (!bytes && bytes !== 0) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function cleanFilenameTitle(filename) {
    const raw = String(filename || '').trim();
    const dotIdx = raw.lastIndexOf('.');
    const base = dotIdx > 0 ? raw.slice(0, dotIdx) : raw;
    return base.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
}

const CATEGORY_COLORS = {
    FAQ: { bg: 'rgba(52, 211, 153, 0.12)', text: '#34D399' },
    PRODUCT: { bg: 'rgba(128, 91, 231, 0.12)', text: '#9B7DF0' },
    PRICE: { bg: 'rgba(230, 184, 77, 0.14)', text: '#E6B84D' },
    POLICY: { bg: 'rgba(251, 191, 36, 0.12)', text: '#FBBF24' },
    SHIPPING: { bg: 'rgba(56, 189, 248, 0.12)', text: '#38BDF8' },
    RETURN: { bg: 'rgba(239, 68, 68, 0.12)', text: '#EF4444' },
    BUSINESS_INFO: { bg: 'rgba(167, 139, 250, 0.12)', text: '#A78BFA' },
    OTHER: { bg: 'rgba(156, 163, 175, 0.12)', text: '#9CA3AF' },
};

const CATEGORY_OPTIONS = Object.keys(CATEGORY_COLORS);

function KnowledgeBasePage() {
    const { user } = useAuth();
    const orgId = getActiveOrganizationId(user);

    const [items, setItems] = useState([]);
    const [loading, setLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState('');
    const [categoryFilter, setCategoryFilter] = useState('ALL');
    const [showCreateModal, setShowCreateModal] = useState(false);
    const [editingItem, setEditingItem] = useState(null);
    const [modalTab, setModalTab] = useState('text');
    const [formData, setFormData] = useState({ title: '', content: '', category: 'FAQ', tags: [] });
    const [tagInput, setTagInput] = useState('');
    const [saving, setSaving] = useState(false);
    const [selectedFile, setSelectedFile] = useState(null);
    const [isDragging, setIsDragging] = useState(false);
    const [uploading, setUploading] = useState(false);
    const [previewing, setPreviewing] = useState(false);
    const [modalError, setModalError] = useState(null);
    const [extractionNotice, setExtractionNotice] = useState(null);
    const [deletingId, setDeletingId] = useState(null);
    const [statusBanner, setStatusBanner] = useState(null);
    const fileInputRef = useRef(null);

    const modalBusy = saving || uploading || previewing;

    const fetchItems = useCallback(async () => {
        try {
            setLoading(true);
            const params = {};
            if (categoryFilter !== 'ALL') params.category = categoryFilter;
            if (searchQuery.trim()) params.search = searchQuery.trim();

            const data = await leadflowService.getKnowledge(params);
            const list = Array.isArray(data) ? data : (data?.items || []);

            const filtered = searchQuery.trim()
                ? list.filter(
                    (item) =>
                        item.title?.toLowerCase().includes(searchQuery.toLowerCase()) ||
                        item.content?.toLowerCase().includes(searchQuery.toLowerCase()) ||
                        (item.tags || []).some((t) => t.toLowerCase().includes(searchQuery.toLowerCase()))
                )
                : list;

            setItems(filtered);
        } catch (error) {
            console.error('Error fetching knowledge base:', error);
            try {
                let query = supabase
                    .from('knowledge_items')
                    .select('*')
                    .eq('organizationId', orgId)
                    .order('createdAt', { ascending: false });
                if (categoryFilter !== 'ALL') {
                    query = query.eq('category', categoryFilter);
                }
                const { data, error: sbErr } = await query;
                if (sbErr) throw sbErr;
                setItems(data || []);
            } catch (sbError) {
                setStatusBanner({
                    type: 'error',
                    message: sbError?.message || 'Failed to load knowledge base articles.',
                });
            }
        } finally {
            setLoading(false);
        }
    }, [orgId, categoryFilter, searchQuery]);

    useEffect(() => {
        fetchItems();
    }, [categoryFilter, orgId]);

    const handleSearch = (e) => {
        e.preventDefault();
        fetchItems();
    };

    const resetModalUploadState = () => {
        setSelectedFile(null);
        setIsDragging(false);
        setModalError(null);
        setExtractionNotice(null);
        if (fileInputRef.current) {
            fileInputRef.current.value = '';
        }
    };

    const openCreate = () => {
        setEditingItem(null);
        setModalTab('text');
        setFormData({ title: '', content: '', category: 'FAQ', tags: [] });
        setTagInput('');
        resetModalUploadState();
        setShowCreateModal(true);
    };

    const openEdit = (item) => {
        setEditingItem(item);
        setModalTab('text');
        const safeCategory = CATEGORY_OPTIONS.includes(item.category) ? item.category : 'FAQ';
        setFormData({
            title: item.title || '',
            content: item.content || '',
            category: safeCategory,
            tags: item.tags || [],
        });
        setTagInput('');
        resetModalUploadState();
        setShowCreateModal(true);
    };

    const handleSelectFile = (file) => {
        if (!file) return;
        setModalError(null);
        setExtractionNotice(null);

        const lowerName = String(file.name || '').toLowerCase();
        const dotIdx = lowerName.lastIndexOf('.');
        const ext = dotIdx >= 0 ? lowerName.slice(dotIdx) : '';

        if (!ALLOWED_UPLOAD_EXTENSIONS.includes(ext)) {
            setSelectedFile(null);
            setModalError(
                ext === '.doc' || ext === '.xls'
                    ? `Legacy ${ext} files are not supported. Please save as ${ext}x (or .csv) and try again.`
                    : 'Unsupported file type. Allowed formats: .pdf, .docx, .xlsx, .csv, .txt, .md'
            );
            return;
        }

        if (file.size > KB_MAX_UPLOAD_BYTES) {
            setSelectedFile(null);
            setModalError(`File is ${formatFileSize(file.size)}, which exceeds the 4 MB serverless limit.`);
            return;
        }

        setSelectedFile(file);
        const autoTitle = cleanFilenameTitle(file.name);
        if (autoTitle) {
            setFormData((prev) => ({ ...prev, title: autoTitle }));
        }
    };

    const buildUploadFormData = (previewOnly) => {
        const fd = new FormData();
        fd.append('file', selectedFile);
        fd.append('category', formData.category);
        fd.append('previewOnly', String(previewOnly));
        if (formData.title.trim()) {
            fd.append('title', formData.title.trim());
        }
        if (formData.tags && formData.tags.length > 0) {
            fd.append('tags', JSON.stringify(formData.tags));
        }
        return fd;
    };

    const handlePreviewUpload = async () => {
        if (!selectedFile || modalBusy) return;
        setPreviewing(true);
        setModalError(null);
        setExtractionNotice(null);

        try {
            const res = await leadflowService.uploadKnowledgeFile(buildUploadFormData(true));
            setFormData((prev) => ({
                ...prev,
                title: res.title || prev.title,
                content: res.content || '',
            }));
            const countLabel =
                res.format === 'pdf' ? `${res.stats?.pagesOrRows || 1} page(s)` : `${res.stats?.pagesOrRows || 0} rows/lines`;
            setExtractionNotice({
                text: `Extracted ${(res.stats?.chars || 0).toLocaleString()} characters (${countLabel}) from .${res.format}. Review or edit before indexing.`,
                warning: res.warning || null,
            });
            setModalTab('text');
        } catch (error) {
            setModalError(
                error?.response?.data?.error ||
                    error?.message ||
                    'Failed to extract text preview from this file.'
            );
        } finally {
            setPreviewing(false);
        }
    };

    const handleUploadAndIndex = async () => {
        if (!selectedFile || modalBusy) return;
        setUploading(true);
        setModalError(null);
        setStatusBanner(null);

        try {
            const res = await leadflowService.uploadKnowledgeFile(buildUploadFormData(false));
            const stats = res?.extraction?.stats;
            const format = res?.extraction?.format || 'file';
            const chunksIndexed = res?.indexing?.chunks_indexed;
            const synced = res?.indexing?.synced !== false;

            const statDetail = stats
                ? `${stats.chars.toLocaleString()} chars, ${stats.pagesOrRows} ${format === 'pdf' ? 'pages' : 'rows/lines'}`
                : format.toUpperCase();

            if (!synced) {
                setStatusBanner({
                    type: 'warning',
                    message: `Saved "${res.title}" (${statDetail}), but AI vector sync failed: ${res?.indexing?.error || 'WF4 unreachable'}.`,
                });
            } else {
                const chunkSuffix =
                    chunksIndexed !== undefined
                        ? ` — ${chunksIndexed} chunk${chunksIndexed === 1 ? '' : 's'} synced to AI vector store`
                        : ' — indexed in AI vector store';
                setStatusBanner({
                    type: 'success',
                    message: `Uploaded "${res.title}" (${statDetail})${chunkSuffix}.${res?.extraction?.warning ? ` Note: ${res.extraction.warning}` : ''}`,
                });
            }

            setShowCreateModal(false);
            resetModalUploadState();
            await fetchItems();
        } catch (error) {
            setModalError(
                error?.response?.data?.error ||
                    error?.message ||
                    'Failed to upload and index document.'
            );
        } finally {
            setUploading(false);
        }
    };

    const handleSave = async () => {
        if (!formData.title.trim() || !formData.content.trim() || saving) return;
        setSaving(true);
        setStatusBanner(null);

        try {
            let result;
            if (editingItem) {
                result = await leadflowService.updateKnowledge(editingItem.id, {
                    title: formData.title.trim(),
                    content: formData.content.trim(),
                    category: formData.category,
                    tags: formData.tags || [],
                });
            } else {
                result = await leadflowService.createKnowledge({
                    title: formData.title.trim(),
                    content: formData.content.trim(),
                    category: formData.category,
                    tags: formData.tags || [],
                });
            }

            const chunksIndexed = result?.indexing?.chunks_indexed;
            setStatusBanner({
                type: 'success',
                message: chunksIndexed !== undefined
                    ? `Article ${editingItem ? 'updated' : 'created'} and indexed (${chunksIndexed} chunk${chunksIndexed === 1 ? '' : 's'} synced to AI vector store).`
                    : `Article ${editingItem ? 'updated' : 'created'} and queued for AI indexing.`,
            });

            setShowCreateModal(false);
            await fetchItems();
        } catch (error) {
            console.error('Error saving knowledge article via Express/WF4:', error);
            setStatusBanner({
                type: 'error',
                message:
                    error?.response?.data?.error ||
                    error?.message ||
                    'Failed to save and index article via Express/WF4.',
            });
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (id) => {
        if (!window.confirm('Delete this knowledge item and remove its AI embeddings?')) return;
        setDeletingId(id);
        setStatusBanner(null);

        try {
            const result = await leadflowService.deleteKnowledge(id);
            const deletedChunks = result?.indexing?.deleted_chunks ?? result?.indexing?.deleted_old_chunks;
            setStatusBanner({
                type: 'success',
                message: deletedChunks !== undefined
                    ? `Article deleted (${deletedChunks} vector chunk${deletedChunks === 1 ? '' : 's'} removed).`
                    : 'Article and its vector embeddings deleted.',
            });
            await fetchItems();
        } catch (error) {
            console.error('Error deleting knowledge article via Express/WF4:', error);
            setStatusBanner({
                type: 'error',
                message:
                    error?.response?.data?.error ||
                    error?.message ||
                    'Failed to delete article via Express/WF4.',
            });
        } finally {
            setDeletingId(null);
        }
    };

    const addTag = () => {
        if (tagInput.trim() && !formData.tags.includes(tagInput.trim())) {
            setFormData((prev) => ({ ...prev, tags: [...prev.tags, tagInput.trim()] }));
            setTagInput('');
        }
    };

    const removeTag = (tag) => {
        setFormData((prev) => ({ ...prev, tags: prev.tags.filter((t) => t !== tag) }));
    };

    const categories = ['ALL', ...CATEGORY_OPTIONS];

    return (
        <div className="lf-page-container" style={{ maxWidth: '1100px', margin: '0 auto' }}>
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px', marginBottom: '24px' }}>
                <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
                        <div style={{
                            width: '32px', height: '32px', borderRadius: '8px',
                            background: 'var(--brand-gradient)',
                            display: 'flex', alignItems: 'center', justifyContent: 'center'
                        }}>
                            <BookOpen size={16} color="#fff" />
                        </div>
                        <h1 style={{ margin: 0, fontSize: '22px', fontWeight: 700, color: 'var(--text-primary, #F5F6FA)' }}>
                            Knowledge Base
                        </h1>
                    </div>
                    <p style={{ margin: '6px 0 0 0', fontSize: '13px', color: 'var(--text-muted, #888)' }}>
                        Manage FAQs, products, shipping, and policies automatically indexed into pgvector RAG
                    </p>
                </div>
                <button
                    onClick={openCreate}
                    style={{
                        padding: '10px 20px', minHeight: '42px', borderRadius: '10px', border: 'none',
                        background: 'var(--brand-gradient)',
                        color: '#fff', fontSize: '13px', fontWeight: 600,
                        cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px',
                        transition: 'all 0.2s'
                    }}
                >
                    <Plus size={16} /> Add Article
                </button>
            </div>

            {statusBanner && (
                <div style={{
                    marginBottom: '18px',
                    padding: '12px 16px',
                    borderRadius: '10px',
                    background: statusBanner.type === 'error'
                        ? 'rgba(239, 68, 68, 0.12)'
                        : statusBanner.type === 'warning'
                        ? 'rgba(245, 158, 11, 0.12)'
                        : 'rgba(52, 211, 153, 0.12)',
                    border: statusBanner.type === 'error'
                        ? '1px solid rgba(239, 68, 68, 0.35)'
                        : statusBanner.type === 'warning'
                        ? '1px solid rgba(245, 158, 11, 0.35)'
                        : '1px solid rgba(52, 211, 153, 0.35)',
                    color: statusBanner.type === 'error'
                        ? '#FCA5A5'
                        : statusBanner.type === 'warning'
                        ? '#FDE68A'
                        : '#34D399',
                    fontSize: '13px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        {statusBanner.type === 'error' ? (
                            <AlertCircle size={15} />
                        ) : statusBanner.type === 'warning' ? (
                            <AlertTriangle size={15} />
                        ) : (
                            <CheckCircle size={15} />
                        )}
                        {statusBanner.message}
                    </span>
                    <button
                        type="button"
                        onClick={() => setStatusBanner(null)}
                        style={{ background: 'transparent', border: 'none', color: 'inherit', cursor: 'pointer' }}
                    >
                        <X size={15} />
                    </button>
                </div>
            )}

            {/* Search + Filters */}
            <div style={{ display: 'flex', gap: '16px', marginBottom: '20px', alignItems: 'center', flexWrap: 'wrap' }}>
                <form onSubmit={handleSearch} style={{ position: 'relative', flex: '1 1 240px', minWidth: 'min(240px, 100%)', maxWidth: '400px' }}>
                    <Search size={16} style={{
                        position: 'absolute', left: '14px', top: '50%',
                        transform: 'translateY(-50%)', color: 'var(--text-muted, #666)'
                    }} />
                    <input
                        type="text"
                        placeholder="Search knowledge base..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        style={{
                            width: '100%', padding: '10px 14px 10px 40px',
                            borderRadius: '10px', border: '1px solid var(--border-subtle, #333)',
                            background: 'var(--bg-input, #262626)',
                            color: 'var(--text-primary, #F5F6FA)', fontSize: '13px',
                            outline: 'none', boxSizing: 'border-box'
                        }}
                    />
                </form>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    {categories.map((cat) => (
                        <button
                            key={cat}
                            onClick={() => setCategoryFilter(cat)}
                            style={{
                                padding: '6px 14px', borderRadius: '14px', border: 'none',
                                fontSize: '12px', fontWeight: 600, cursor: 'pointer',
                                background: categoryFilter === cat
                                    ? 'var(--brand-gradient)'
                                    : 'rgba(255,255,255,0.06)',
                                color: categoryFilter === cat ? '#fff' : 'var(--text-muted, #888)',
                                transition: 'all 0.2s'
                            }}
                        >
                            {cat === 'ALL' ? 'All' : cat}
                        </button>
                    ))}
                </div>
            </div>

            {/* Items Grid */}
            {loading ? (
                <div style={{ display: 'flex', justifyContent: 'center', padding: '60px' }}>
                    <Loader2 className="spin" size={28} style={{ color: '#805BE7' }} />
                </div>
            ) : items.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '80px 20px', color: 'var(--text-muted, #555)' }}>
                    <FileText size={56} style={{ marginBottom: '16px', opacity: 0.2 }} />
                    <div style={{ fontSize: '16px', fontWeight: 600, color: 'var(--text-primary, #F5F6FA)', marginBottom: '6px' }}>
                        No articles yet
                    </div>
                    <div style={{ fontSize: '13px', marginBottom: '20px' }}>
                        Create your first knowledge base article to train the AI assistant
                    </div>
                    <button onClick={openCreate} style={{
                        padding: '10px 24px', borderRadius: '10px', border: 'none',
                        background: 'var(--brand-gradient)',
                        color: '#fff', fontSize: '13px', fontWeight: 600, cursor: 'pointer'
                    }}>
                        <Plus size={16} style={{ display: 'inline', marginRight: '6px' }} /> Create Article
                    </button>
                </div>
            ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(280px, 100%), 1fr))', gap: '16px' }}>
                    {items.map((item) => (
                        <div key={item.id} style={{
                            padding: '20px', borderRadius: '12px',
                            background: 'var(--bg-surface, #1E2025)',
                            border: '1px solid var(--border-subtle, #2a2a2a)',
                            transition: 'all 0.2s'
                        }}
                            onMouseEnter={(e) => { e.currentTarget.style.borderColor = 'rgba(128, 91, 231,0.3)'; }}
                            onMouseLeave={(e) => { e.currentTarget.style.borderColor = 'var(--border-subtle, #2a2a2a)'; }}
                        >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
                                <span style={{
                                    padding: '3px 10px', borderRadius: '8px', fontSize: '10px',
                                    fontWeight: 600, display: 'inline-block',
                                    background: CATEGORY_COLORS[item.category]?.bg || 'rgba(107,114,128,0.12)',
                                    color: CATEGORY_COLORS[item.category]?.text || '#9CA3AF'
                                }}>
                                    {item.category || 'OTHER'}
                                </span>
                                <div style={{ display: 'flex', gap: '4px' }}>
                                    <button
                                        onClick={() => openEdit(item)}
                                        disabled={deletingId === item.id}
                                        style={{
                                            width: '36px', height: '36px', borderRadius: '8px', border: 'none',
                                            background: 'transparent', color: 'var(--text-muted, #666)',
                                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                                            cursor: 'pointer'
                                        }}
                                        title="Edit & re-index"
                                    >
                                        <Edit3 size={15} />
                                    </button>
                                    <button
                                        onClick={() => handleDelete(item.id)}
                                        disabled={deletingId === item.id}
                                        style={{
                                            width: '36px', height: '36px', borderRadius: '8px', border: 'none',
                                            background: 'transparent', color: deletingId === item.id ? '#EF4444' : 'var(--text-muted, #666)',
                                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                                            cursor: deletingId === item.id ? 'not-allowed' : 'pointer'
                                        }}
                                        title="Delete article & embeddings"
                                    >
                                        {deletingId === item.id ? <Loader2 className="spin" size={15} /> : <Trash2 size={15} />}
                                    </button>
                                </div>
                            </div>
                            <h3 style={{ margin: '0 0 8px 0', fontSize: '15px', fontWeight: 600, color: 'var(--text-primary, #F5F6FA)' }}>
                                {item.title}
                            </h3>
                            <p style={{ margin: '0 0 12px 0', fontSize: '12px', color: 'var(--text-muted, #888)', lineHeight: 1.5, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical' }}>
                                {item.content}
                            </p>
                            {item.tags && item.tags.length > 0 && (
                                <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                                    {item.tags.map((tag, i) => (
                                        <span key={i} style={{
                                            padding: '2px 8px', borderRadius: '6px',
                                            background: 'rgba(255,255,255,0.04)',
                                            color: 'var(--text-muted, #888)', fontSize: '10px'
                                        }}>
                                            #{tag}
                                        </span>
                                    ))}
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}

            {/* Create/Edit Modal */}
            {showCreateModal && (
                <div style={{
                    position: 'fixed', inset: 0, zIndex: 1300,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)', padding: '12px'
                }} onClick={() => { if (!modalBusy) setShowCreateModal(false); }}>
                    <div className="lf-modal-panel" style={{
                        width: '100%', maxWidth: '580px', maxHeight: '90dvh', overflowY: 'auto',
                        padding: '20px', borderRadius: '16px',
                        background: 'var(--bg-surface, #1E2025)',
                        border: '1px solid var(--border-subtle, #333)'
                    }} onClick={(e) => e.stopPropagation()}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                            <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: 'var(--text-primary, #F5F6FA)' }}>
                                {editingItem ? 'Edit Article' : 'Add Knowledge'}
                            </h3>
                            <button
                                onClick={() => { if (!modalBusy) setShowCreateModal(false); }}
                                disabled={modalBusy}
                                style={{ width: '40px', height: '40px', borderRadius: '8px', border: 'none', background: 'transparent', color: 'var(--text-muted, #888)', cursor: modalBusy ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                            >
                                <X size={18} />
                            </button>
                        </div>

                        {!editingItem && (
                            <div style={{
                                display: 'grid',
                                gridTemplateColumns: '1fr 1fr',
                                gap: '6px',
                                padding: '4px',
                                borderRadius: '10px',
                                background: 'var(--bg-input, #262626)',
                                border: '1px solid var(--border-subtle, #333)',
                                marginBottom: '18px',
                            }}>
                                <button
                                    type="button"
                                    disabled={modalBusy}
                                    onClick={() => { setModalError(null); setModalTab('text'); }}
                                    style={{
                                        padding: '8px 12px', borderRadius: '7px', border: 'none',
                                        background: modalTab === 'text' ? 'var(--brand-gradient)' : 'transparent',
                                        color: modalTab === 'text' ? '#fff' : 'var(--text-muted, #A9ADB8)',
                                        fontSize: '12px', fontWeight: 600,
                                        cursor: modalBusy ? 'not-allowed' : 'pointer',
                                        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                                    }}
                                >
                                    <FileText size={14} /> Write Text
                                </button>
                                <button
                                    type="button"
                                    disabled={modalBusy}
                                    onClick={() => { setModalError(null); setModalTab('upload'); }}
                                    style={{
                                        padding: '8px 12px', borderRadius: '7px', border: 'none',
                                        background: modalTab === 'upload' ? 'var(--brand-gradient)' : 'transparent',
                                        color: modalTab === 'upload' ? '#fff' : 'var(--text-muted, #A9ADB8)',
                                        fontSize: '12px', fontWeight: 600,
                                        cursor: modalBusy ? 'not-allowed' : 'pointer',
                                        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                                    }}
                                >
                                    <Upload size={14} /> Upload File
                                </button>
                            </div>
                        )}

                        {modalError && (
                            <div style={{
                                marginBottom: '14px', padding: '10px 12px', borderRadius: '8px',
                                background: 'rgba(239, 68, 68, 0.12)', border: '1px solid rgba(239, 68, 68, 0.35)',
                                color: '#FCA5A5', fontSize: '12px', display: 'flex', alignItems: 'flex-start', gap: '8px',
                                lineHeight: 1.45,
                            }}>
                                <AlertCircle size={14} style={{ flexShrink: 0, marginTop: '2px' }} />
                                <span>{modalError}</span>
                            </div>
                        )}

                        {extractionNotice && modalTab === 'text' && (
                            <div style={{
                                marginBottom: '14px', padding: '10px 12px', borderRadius: '8px',
                                background: 'rgba(52, 211, 153, 0.1)', border: '1px solid rgba(52, 211, 153, 0.3)',
                                color: '#6EE7B7', fontSize: '12px', lineHeight: 1.45,
                            }}>
                                <div>{extractionNotice.text}</div>
                                {extractionNotice.warning && (
                                    <div style={{ marginTop: '4px', color: '#FDE68A' }}>
                                        {extractionNotice.warning}
                                    </div>
                                )}
                            </div>
                        )}

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                            {modalTab === 'upload' && !editingItem && (
                                <div>
                                    <input
                                        ref={fileInputRef}
                                        type="file"
                                        accept=".pdf,.docx,.xlsx,.csv,.txt,.md"
                                        style={{ display: 'none' }}
                                        onChange={(e) => handleSelectFile(e.target.files?.[0])}
                                    />
                                    <div
                                        role="button"
                                        tabIndex={0}
                                        onClick={() => { if (!modalBusy) fileInputRef.current?.click(); }}
                                        onKeyDown={(e) => {
                                            if ((e.key === 'Enter' || e.key === ' ') && !modalBusy) {
                                                e.preventDefault();
                                                fileInputRef.current?.click();
                                            }
                                        }}
                                        onDragOver={(e) => {
                                            e.preventDefault();
                                            if (!modalBusy) setIsDragging(true);
                                        }}
                                        onDragLeave={(e) => {
                                            e.preventDefault();
                                            setIsDragging(false);
                                        }}
                                        onDrop={(e) => {
                                            e.preventDefault();
                                            setIsDragging(false);
                                            if (!modalBusy && e.dataTransfer?.files?.[0]) {
                                                handleSelectFile(e.dataTransfer.files[0]);
                                            }
                                        }}
                                        style={{
                                            padding: '24px 16px',
                                            borderRadius: '12px',
                                            border: isDragging
                                                ? '2px dashed #9B7DF0'
                                                : selectedFile
                                                ? '1.5px dashed rgba(52, 211, 153, 0.55)'
                                                : '1.5px dashed var(--border-subtle, #444)',
                                            background: isDragging
                                                ? 'rgba(128, 91, 231, 0.12)'
                                                : 'rgba(255, 255, 255, 0.02)',
                                            textAlign: 'center',
                                            cursor: modalBusy ? 'not-allowed' : 'pointer',
                                            transition: 'all 0.2s',
                                        }}
                                    >
                                        <div style={{
                                            width: '40px', height: '40px', borderRadius: '10px',
                                            background: 'rgba(128, 91, 231, 0.14)',
                                            color: '#B79FF8',
                                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                                            margin: '0 auto 10px auto',
                                        }}>
                                            <FileUp size={20} />
                                        </div>
                                        {selectedFile ? (
                                            <div>
                                                <div style={{ fontSize: '13px', fontWeight: 600, color: '#34D399' }}>
                                                    {selectedFile.name}
                                                </div>
                                                <div style={{ fontSize: '11px', color: 'var(--text-muted, #888)', marginTop: '4px' }}>
                                                    {formatFileSize(selectedFile.size)} · Click or drop another file to replace
                                                </div>
                                            </div>
                                        ) : (
                                            <div>
                                                <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary, #F5F6FA)' }}>
                                                    Drag & drop a document here, or click to browse
                                                </div>
                                                <div style={{ fontSize: '11px', color: 'var(--text-muted, #888)', marginTop: '6px' }}>
                                                    Supports PDF, Word (.docx), Excel (.xlsx), CSV, TXT, and Markdown — max 4 MB
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                    {selectedFile && !modalBusy && (
                                        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '6px' }}>
                                            <button
                                                type="button"
                                                onClick={() => resetModalUploadState()}
                                                style={{
                                                    background: 'transparent', border: 'none', color: '#FCA5A5',
                                                    fontSize: '11px', fontWeight: 600, cursor: 'pointer', padding: '2px 4px',
                                                }}
                                            >
                                                Clear selected file
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}

                            <div>
                                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted, #888)', marginBottom: '6px' }}>
                                    {modalTab === 'upload' && !editingItem ? 'Document Title' : 'Title'}
                                </label>
                                <input type="text" value={formData.title} disabled={modalBusy}
                                    onChange={(e) => setFormData((prev) => ({ ...prev, title: e.target.value }))}
                                    placeholder={modalTab === 'upload' ? 'Auto-filled from filename (editable)' : 'Article title'}
                                    style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--border-subtle, #333)', background: 'var(--bg-input, #262626)', color: 'var(--text-primary, #F5F6FA)', fontSize: '13px', outline: 'none', boxSizing: 'border-box' }} />
                            </div>
                            <div>
                                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted, #888)', marginBottom: '6px' }}>Category</label>
                                <select value={formData.category} disabled={modalBusy}
                                    onChange={(e) => setFormData((prev) => ({ ...prev, category: e.target.value }))}
                                    style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--border-subtle, #333)', background: 'var(--bg-input, #262626)', color: 'var(--text-primary, #F5F6FA)', fontSize: '13px', outline: 'none' }}>
                                    {CATEGORY_OPTIONS.map((cat) => (
                                        <option key={cat} value={cat}>{cat}</option>
                                    ))}
                                </select>
                            </div>

                            {(modalTab === 'text' || editingItem) && (
                                <div>
                                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted, #888)', marginBottom: '6px' }}>Content</label>
                                    <textarea value={formData.content} disabled={modalBusy}
                                        onChange={(e) => setFormData((prev) => ({ ...prev, content: e.target.value }))}
                                        placeholder="Write your article content here..."
                                        rows={6}
                                        style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--border-subtle, #333)', background: 'var(--bg-input, #262626)', color: 'var(--text-primary, #F5F6FA)', fontSize: '13px', outline: 'none', resize: 'vertical', boxSizing: 'border-box', fontFamily: 'inherit', lineHeight: 1.5 }} />
                                </div>
                            )}

                            <div>
                                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted, #888)', marginBottom: '6px' }}>Tags</label>
                                <div style={{ display: 'flex', gap: '8px' }}>
                                    <input type="text" value={tagInput} disabled={modalBusy}
                                        onChange={(e) => setTagInput(e.target.value)}
                                        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } }}
                                        placeholder="Add a tag and press Enter"
                                        style={{ flex: 1, padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--border-subtle, #333)', background: 'var(--bg-input, #262626)', color: 'var(--text-primary, #F5F6FA)', fontSize: '13px', outline: 'none' }} />
                                    <button type="button" onClick={addTag} disabled={modalBusy} style={{ padding: '10px 16px', borderRadius: '8px', border: 'none', background: 'rgba(128, 91, 231,0.15)', color: '#9B7DF0', fontSize: '12px', fontWeight: 600, cursor: modalBusy ? 'not-allowed' : 'pointer' }}>Add</button>
                                </div>
                                {formData.tags.length > 0 && (
                                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '8px' }}>
                                        {formData.tags.map((tag, i) => (
                                            <span key={i} style={{
                                                display: 'flex', alignItems: 'center', gap: '4px',
                                                padding: '3px 8px', borderRadius: '6px',
                                                background: 'rgba(128, 91, 231,0.1)',
                                                color: '#9B7DF0', fontSize: '11px'
                                            }}>
                                                #{tag}
                                                <button type="button" onClick={() => removeTag(tag)} disabled={modalBusy} style={{ padding: 0, border: 'none', background: 'transparent', color: '#9B7DF0', cursor: 'pointer', fontSize: '12px', lineHeight: 1 }}>×</button>
                                            </span>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {modalTab === 'upload' && !editingItem ? (
                                <div style={{ display: 'flex', gap: '10px', marginTop: '8px', flexWrap: 'wrap' }}>
                                    <button
                                        type="button"
                                        onClick={handlePreviewUpload}
                                        disabled={!selectedFile || modalBusy}
                                        style={{
                                            padding: '12px 16px', borderRadius: '10px',
                                            border: '1px solid rgba(128, 91, 231, 0.45)',
                                            background: 'rgba(128, 91, 231, 0.12)',
                                            color: !selectedFile || modalBusy ? 'var(--text-muted, #6B7280)' : '#D8CCFF',
                                            fontSize: '13px', fontWeight: 600,
                                            cursor: !selectedFile || modalBusy ? 'not-allowed' : 'pointer',
                                            opacity: !selectedFile ? 0.5 : 1,
                                            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                                        }}
                                    >
                                        {previewing ? <Loader2 className="spin" size={15} /> : <Eye size={15} />}
                                        {previewing ? 'Extracting...' : 'Extract & Preview'}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleUploadAndIndex}
                                        disabled={!selectedFile || modalBusy}
                                        style={{
                                            flex: 1, minWidth: '180px',
                                            padding: '12px', borderRadius: '10px', border: 'none',
                                            background: !selectedFile || modalBusy
                                                ? 'rgba(128, 91, 231,0.3)' : 'var(--brand-gradient)',
                                            color: '#fff', fontSize: '14px', fontWeight: 600,
                                            cursor: !selectedFile || modalBusy ? 'not-allowed' : 'pointer',
                                            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                                        }}
                                    >
                                        {uploading ? (
                                            <>
                                                <Loader2 className="spin" size={16} />
                                                Extracting text & indexing into AI...
                                            </>
                                        ) : (
                                            <>
                                                <Upload size={16} />
                                                Upload & Index
                                            </>
                                        )}
                                    </button>
                                </div>
                            ) : (
                                <button type="button" onClick={handleSave} disabled={!formData.title.trim() || !formData.content.trim() || modalBusy}
                                    style={{
                                        padding: '12px', borderRadius: '10px', border: 'none',
                                        background: !formData.title.trim() || !formData.content.trim() || modalBusy
                                            ? 'rgba(128, 91, 231,0.3)' : 'var(--brand-gradient)',
                                        color: '#fff', fontSize: '14px', fontWeight: 600,
                                        cursor: !formData.title.trim() || !formData.content.trim() || modalBusy ? 'not-allowed' : 'pointer',
                                        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                                        marginTop: '8px'
                                    }}>
                                    {saving ? (
                                        <>
                                            <Loader2 className="spin" size={16} />
                                            Indexing in AI Knowledge Base...
                                        </>
                                    ) : editingItem ? 'Update & Re-index Article' : 'Create & Index Article'}
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            )}

            <style>{`
                @keyframes lf-spin { to { transform: rotate(360deg); } }
                .spin { animation: lf-spin 1s linear infinite; }
            `}</style>
        </div>
    );
}

export default KnowledgeBasePage;
