import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../supabaseClient';
import { useAuth } from '../context/AuthContext';
import leadflowService from '../services/leadflowService';
import { getActiveOrganizationId } from '../utils/organization';
import { BookOpen, Search, Plus, Loader2, X, FileText, Edit3, Trash2, CheckCircle, AlertCircle } from 'lucide-react';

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
    const [formData, setFormData] = useState({ title: '', content: '', category: 'FAQ', tags: [] });
    const [tagInput, setTagInput] = useState('');
    const [saving, setSaving] = useState(false);
    const [deletingId, setDeletingId] = useState(null);
    const [statusBanner, setStatusBanner] = useState(null);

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

    const openCreate = () => {
        setEditingItem(null);
        setFormData({ title: '', content: '', category: 'FAQ', tags: [] });
        setShowCreateModal(true);
    };

    const openEdit = (item) => {
        setEditingItem(item);
        const safeCategory = CATEGORY_OPTIONS.includes(item.category) ? item.category : 'FAQ';
        setFormData({
            title: item.title || '',
            content: item.content || '',
            category: safeCategory,
            tags: item.tags || [],
        });
        setShowCreateModal(true);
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
        <div style={{ padding: '24px 32px', maxWidth: '1100px', margin: '0 auto' }}>
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '24px' }}>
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
                        padding: '10px 20px', borderRadius: '10px', border: 'none',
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
                        : 'rgba(52, 211, 153, 0.12)',
                    border: statusBanner.type === 'error'
                        ? '1px solid rgba(239, 68, 68, 0.35)'
                        : '1px solid rgba(52, 211, 153, 0.35)',
                    color: statusBanner.type === 'error' ? '#FCA5A5' : '#34D399',
                    fontSize: '13px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        {statusBanner.type === 'error' ? <AlertCircle size={15} /> : <CheckCircle size={15} />}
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
                <form onSubmit={handleSearch} style={{ position: 'relative', flex: 1, minWidth: '240px', maxWidth: '400px' }}>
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
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '16px' }}>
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
                                            padding: '4px', borderRadius: '6px', border: 'none',
                                            background: 'transparent', color: 'var(--text-muted, #666)',
                                            cursor: 'pointer'
                                        }}
                                        title="Edit & re-index"
                                    >
                                        <Edit3 size={14} />
                                    </button>
                                    <button
                                        onClick={() => handleDelete(item.id)}
                                        disabled={deletingId === item.id}
                                        style={{
                                            padding: '4px', borderRadius: '6px', border: 'none',
                                            background: 'transparent', color: deletingId === item.id ? '#EF4444' : 'var(--text-muted, #666)',
                                            cursor: deletingId === item.id ? 'not-allowed' : 'pointer'
                                        }}
                                        title="Delete article & embeddings"
                                    >
                                        {deletingId === item.id ? <Loader2 className="spin" size={14} /> : <Trash2 size={14} />}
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
                    position: 'fixed', inset: 0, zIndex: 1000,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)'
                }} onClick={() => { if (!saving) setShowCreateModal(false); }}>
                    <div style={{
                        width: '560px', maxHeight: '85vh', overflowY: 'auto',
                        padding: '28px', borderRadius: '16px',
                        background: 'var(--bg-surface, #1E2025)',
                        border: '1px solid var(--border-subtle, #333)'
                    }} onClick={(e) => e.stopPropagation()}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                            <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: 'var(--text-primary, #F5F6FA)' }}>
                                {editingItem ? 'Edit Article' : 'New Article'}
                            </h3>
                            <button
                                onClick={() => { if (!saving) setShowCreateModal(false); }}
                                disabled={saving}
                                style={{ padding: '4px', borderRadius: '6px', border: 'none', background: 'transparent', color: 'var(--text-muted, #888)', cursor: saving ? 'not-allowed' : 'pointer' }}
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                            <div>
                                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted, #888)', marginBottom: '6px' }}>Title</label>
                                <input type="text" value={formData.title} disabled={saving}
                                    onChange={(e) => setFormData((prev) => ({ ...prev, title: e.target.value }))}
                                    placeholder="Article title"
                                    style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--border-subtle, #333)', background: 'var(--bg-input, #262626)', color: 'var(--text-primary, #F5F6FA)', fontSize: '13px', outline: 'none', boxSizing: 'border-box' }} />
                            </div>
                            <div>
                                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted, #888)', marginBottom: '6px' }}>Category</label>
                                <select value={formData.category} disabled={saving}
                                    onChange={(e) => setFormData((prev) => ({ ...prev, category: e.target.value }))}
                                    style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--border-subtle, #333)', background: 'var(--bg-input, #262626)', color: 'var(--text-primary, #F5F6FA)', fontSize: '13px', outline: 'none' }}>
                                    {CATEGORY_OPTIONS.map((cat) => (
                                        <option key={cat} value={cat}>{cat}</option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted, #888)', marginBottom: '6px' }}>Content</label>
                                <textarea value={formData.content} disabled={saving}
                                    onChange={(e) => setFormData((prev) => ({ ...prev, content: e.target.value }))}
                                    placeholder="Write your article content here..."
                                    rows={6}
                                    style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--border-subtle, #333)', background: 'var(--bg-input, #262626)', color: 'var(--text-primary, #F5F6FA)', fontSize: '13px', outline: 'none', resize: 'vertical', boxSizing: 'border-box', fontFamily: 'inherit', lineHeight: 1.5 }} />
                            </div>
                            <div>
                                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted, #888)', marginBottom: '6px' }}>Tags</label>
                                <div style={{ display: 'flex', gap: '8px' }}>
                                    <input type="text" value={tagInput} disabled={saving}
                                        onChange={(e) => setTagInput(e.target.value)}
                                        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } }}
                                        placeholder="Add a tag and press Enter"
                                        style={{ flex: 1, padding: '10px 14px', borderRadius: '8px', border: '1px solid var(--border-subtle, #333)', background: 'var(--bg-input, #262626)', color: 'var(--text-primary, #F5F6FA)', fontSize: '13px', outline: 'none' }} />
                                    <button onClick={addTag} disabled={saving} style={{ padding: '10px 16px', borderRadius: '8px', border: 'none', background: 'rgba(128, 91, 231,0.15)', color: '#9B7DF0', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}>Add</button>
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
                                                <button onClick={() => removeTag(tag)} disabled={saving} style={{ padding: 0, border: 'none', background: 'transparent', color: '#9B7DF0', cursor: 'pointer', fontSize: '12px', lineHeight: 1 }}>×</button>
                                            </span>
                                        ))}
                                    </div>
                                )}
                            </div>
                            <button onClick={handleSave} disabled={!formData.title.trim() || !formData.content.trim() || saving}
                                style={{
                                    padding: '12px', borderRadius: '10px', border: 'none',
                                    background: !formData.title.trim() || !formData.content.trim() || saving
                                        ? 'rgba(128, 91, 231,0.3)' : 'var(--brand-gradient)',
                                    color: '#fff', fontSize: '14px', fontWeight: 600,
                                    cursor: !formData.title.trim() || !formData.content.trim() || saving ? 'not-allowed' : 'pointer',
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
