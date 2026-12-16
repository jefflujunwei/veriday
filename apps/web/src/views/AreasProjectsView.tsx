import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Calendar,
  FolderKanban,
  Layers,
  Palette,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  AREA_COLOR_PRESETS,
  diffDays,
  getCurrentCycleCompletionLog,
  isItemDone,
  type ProjectStatus,
} from '@daybook/core';
import { AreaColorPalette } from '../components/AreaColorPalette';
import { ItemRow } from '../components/ItemRow';
import { useDayBook } from '../store/DayBookContext';

const PROJECT_STATUS_META: Record<ProjectStatus, { label: string; color: string }> = {
  planned: { label: '计划中', color: '#8C8275' },
  active: { label: '推进中', color: '#4B7296' },
  on_hold: { label: '暂搁置', color: '#B07B2F' },
  completed: { label: '已完成', color: '#537F65' },
};

export const AreasProjectsView: React.FC = () => {
  const {
    today,
    activeAreas,
    activeProjects,
    archivedProjects,
    activeItems,
    activeStatuses,
    completionLogs,
    getEffectiveArea,
    getAreaCardSurface,
    openNewItemDrawer,
    upsertArea,
    upsertProject,
    archiveProject,
    unarchiveProject,
    deleteProject,
  } = useDayBook();

  const [selectedAreaId, setSelectedAreaId] = useState<string | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [projectTab, setProjectTab] = useState<'active' | 'archived'>('active');
  const [addingProject, setAddingProject] = useState(false);
  const [newProjName, setNewProjName] = useState('');
  const [newProjAreaId, setNewProjAreaId] = useState<string>('');
  const [newProjTarget, setNewProjTarget] = useState('');

  const [addingArea, setAddingArea] = useState(false);
  const [newAreaName, setNewAreaName] = useState('');
  const [newAreaPalette, setNewAreaPalette] = useState(() => ({
    color: AREA_COLOR_PRESETS[0].color,
    cardBgLight: AREA_COLOR_PRESETS[0].cardBgLight,
    cardBgDark: AREA_COLOR_PRESETS[0].cardBgDark,
  }));
  const [editingAreaId, setEditingAreaId] = useState<string | null>(null);

  const statusMap = useMemo(() => new Map(activeStatuses.map((s) => [s.id, s])), [activeStatuses]);

  const filteredProjects = useMemo(() => {
    const source = projectTab === 'archived' ? archivedProjects : activeProjects;
    return source.filter((p) => !selectedAreaId || p.areaId === selectedAreaId);
  }, [activeProjects, archivedProjects, projectTab, selectedAreaId]);

  const selectedProject = useMemo(
    () =>
      [...activeProjects, ...archivedProjects].find((p) => p.id === selectedProjectId) ?? null,
    [activeProjects, archivedProjects, selectedProjectId],
  );

  const [projNameDraft, setProjNameDraft] = useState('');
  const [projNotesDraft, setProjNotesDraft] = useState('');
  const projComposingRef = useRef(false);
  const projSaveTimerRef = useRef<number | null>(null);
  const projDraftRef = useRef<{ id: string | null; name: string; notesMd: string }>({
    id: null,
    name: '',
    notesMd: '',
  });
  const selectedProjRef = useRef(selectedProject);
  selectedProjRef.current = selectedProject;

  useEffect(() => {
    if (projSaveTimerRef.current !== null) {
      window.clearTimeout(projSaveTimerRef.current);
      projSaveTimerRef.current = null;
    }
    if (!selectedProject) {
      setProjNameDraft('');
      setProjNotesDraft('');
      projDraftRef.current = { id: null, name: '', notesMd: '' };
      return;
    }
    setProjNameDraft(selectedProject.name);
    setProjNotesDraft(selectedProject.notesMd);
    projDraftRef.current = {
      id: selectedProject.id,
      name: selectedProject.name,
      notesMd: selectedProject.notesMd,
    };
  }, [selectedProject?.id]);

  const scheduleProjectDraftSave = (nextName: string, nextNotes: string) => {
    const cur = selectedProjRef.current;
    if (!cur) return;
    projDraftRef.current = { id: cur.id, name: nextName, notesMd: nextNotes };
    if (projSaveTimerRef.current !== null) window.clearTimeout(projSaveTimerRef.current);
    projSaveTimerRef.current = window.setTimeout(() => {
      projSaveTimerRef.current = null;
      if (projComposingRef.current) return;
      const latest = selectedProjRef.current;
      if (!latest || latest.id !== projDraftRef.current.id) return;
      void upsertProject({
        ...latest,
        name: projDraftRef.current.name,
        notesMd: projDraftRef.current.notesMd,
      });
    }, 350);
  };

  const flushProjectDraftSave = () => {
    if (projSaveTimerRef.current !== null) {
      window.clearTimeout(projSaveTimerRef.current);
      projSaveTimerRef.current = null;
    }
    const latest = selectedProjRef.current;
    if (!latest || latest.id !== projDraftRef.current.id) return;
    if (
      latest.name !== projDraftRef.current.name ||
      latest.notesMd !== projDraftRef.current.notesMd
    ) {
      void upsertProject({
        ...latest,
        name: projDraftRef.current.name,
        notesMd: projDraftRef.current.notesMd,
      });
    }
  };

  const visibleTasks = useMemo(() => {
    return activeItems
      .filter((it) => {
        if (selectedProjectId) return it.projectId === selectedProjectId;
        if (selectedAreaId) return getEffectiveArea(it)?.id === selectedAreaId;
        return true;
      })
      .sort((a, b) => {
        const da = (
          a.recurrence
            ? Boolean(getCurrentCycleCompletionLog(a, completionLogs, today))
            : isItemDone(a, statusMap)
        )
          ? 1
          : 0;
        const db = (
          b.recurrence
            ? Boolean(getCurrentCycleCompletionLog(b, completionLogs, today))
            : isItemDone(b, statusMap)
        )
          ? 1
          : 0;
        if (da !== db) return da - db;
        return (a.dueDate ?? a.nextOccurrenceDate ?? '9999-12-31').localeCompare(
          b.dueDate ?? b.nextOccurrenceDate ?? '9999-12-31',
        );
      });
  }, [activeItems, completionLogs, getEffectiveArea, selectedAreaId, selectedProjectId, statusMap, today]);

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjName.trim()) return;
    const created = await upsertProject({
      name: newProjName.trim(),
      areaId: newProjAreaId || selectedAreaId || null,
      targetDate: newProjTarget || null,
      status: 'active',
    });
    setNewProjName('');
    setNewProjTarget('');
    setAddingProject(false);
    setSelectedProjectId(created.id);
  };

  const handleCreateArea = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAreaName.trim()) return;
    await upsertArea({
      name: newAreaName.trim(),
      color: newAreaPalette.color,
      cardBgLight: newAreaPalette.cardBgLight,
      cardBgDark: newAreaPalette.cardBgDark,
    });
    setNewAreaName('');
    setAddingArea(false);
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-20 md:pb-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[var(--ink-primary)]">领域与项目（Area → Project → Task）</h1>
          <p className="text-xs text-[var(--ink-muted)]">
            借鉴 Notion Ultimate Brain 层级：每个事项单一归属一个领域（决定日历卡片底色），按需归入阶段性项目
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setAddingArea((v) => !v)}
            className="inline-flex items-center gap-1 rounded-xl bg-[var(--bg-subtle)] px-3 py-1.5 font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
          >
            <Plus className="h-3.5 w-3.5" /> 新领域
          </button>
          <button
            type="button"
            onClick={() => {
              setNewProjAreaId(selectedAreaId ?? activeAreas[0]?.id ?? '');
              setAddingProject((v) => !v);
            }}
            className="inline-flex items-center gap-1 rounded-xl bg-[var(--accent)] px-3.5 py-1.5 font-medium text-white hover:bg-[var(--accent-hover)]"
          >
            <Plus className="h-3.5 w-3.5" /> 新建项目
          </button>
        </div>
      </div>

      {/* Inline New Area form */}
      {addingArea && (
        <form
          onSubmit={handleCreateArea}
          className="journal-card rounded-2xl p-4 space-y-3 text-xs"
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              type="text"
              value={newAreaName}
              onChange={(e) => setNewAreaName(e.target.value)}
              placeholder="新领域名称（如：副业、旅行）"
              className="flex-1 min-w-[180px] rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-3 py-1.5 text-sm"
              autoFocus
            />
            <button
              type="submit"
              className="rounded-xl bg-[var(--accent)] px-3.5 py-1.5 font-medium text-white"
            >
              保存领域
            </button>
          </div>
          <AreaColorPalette selectedColor={newAreaPalette.color} onSelect={setNewAreaPalette} />
        </form>
      )}

      {/* Inline New Project form */}
      {addingProject && (
        <form
          onSubmit={handleCreateProject}
          className="journal-card rounded-2xl p-4 flex flex-wrap items-center gap-2.5 text-xs"
        >
          <input
            type="text"
            value={newProjName}
            onChange={(e) => setNewProjName(e.target.value)}
            placeholder="项目名称（如：Q4 合同归档、家庭年度体检）"
            className="flex-1 min-w-[200px] rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-3 py-1.5 text-sm"
            autoFocus
          />
          <select
            value={newProjAreaId}
            onChange={(e) => setNewProjAreaId(e.target.value)}
            className="rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-3 py-1.5"
          >
            <option value="">选择所属领域</option>
            {activeAreas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={newProjTarget}
            onChange={(e) => setNewProjTarget(e.target.value)}
            className="rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-2.5 py-1.5"
            title="目标完成日期"
          />
          <button
            type="submit"
            className="rounded-xl bg-[var(--accent)] px-4 py-1.5 font-medium text-white"
          >
            创建项目
          </button>
        </form>
      )}

      {/* Tier 1: Areas Pastel Cards */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <h2 className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-secondary)]">
            <Layers className="h-3.5 w-3.5 text-[var(--accent)]" />
            领域 Areas（点击按领域筛选）
          </h2>
          {(selectedAreaId || selectedProjectId) && (
            <button
              type="button"
              onClick={() => {
                setSelectedAreaId(null);
                setSelectedProjectId(null);
              }}
              className="text-xs text-[var(--accent)] hover:underline"
            >
              查看全部
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {activeAreas.map((area) => {
            const surface = getAreaCardSurface(area);
            const selected = selectedAreaId === area.id;
            const projCnt = activeProjects.filter((p) => p.areaId === area.id).length;
            const openTaskCnt = activeItems.filter(
              (it) => getEffectiveArea(it)?.id === area.id && !isItemDone(it, statusMap),
            ).length;

                return (
                  <div
                    key={area.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      setSelectedAreaId(selected ? null : area.id);
                      setSelectedProjectId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedAreaId(selected ? null : area.id);
                        setSelectedProjectId(null);
                      }
                    }}
                    style={{
                      backgroundColor: surface.bg,
                      borderTopColor: selected ? area.color : surface.border,
                      borderRightColor: selected ? area.color : surface.border,
                      borderBottomColor: selected ? area.color : surface.border,
                      borderLeftColor: area.color,
                      borderLeftWidth: 3,
                    }}
                    className={`cursor-pointer rounded-2xl border p-3.5 text-left transition hover:shadow-sm ${
                      selected ? 'ring-2' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: area.color }}
                        />
                        <span className="truncate text-sm font-bold" style={{ color: area.color }}>
                          {area.name}
                        </span>
                      </div>
                      <button
                        type="button"
                        title="调整领域颜色"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingAreaId(editingAreaId === area.id ? null : area.id);
                        }}
                        className="rounded-lg p-1 text-[var(--ink-secondary)] opacity-65 hover:bg-[var(--bg-card)]/80 hover:opacity-100"
                      >
                        <Palette className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="mt-2 flex items-center gap-2 text-[11px] text-[var(--ink-secondary)] tabular-nums">
                      <span>{projCnt} 项目</span>
                      <span>·</span>
                      <span>{openTaskCnt} 待办</span>
                    </div>
                  </div>
                );
              })}
            </div>
            {(() => {
              const editingArea = activeAreas.find((a) => a.id === editingAreaId) ?? null;
              if (!editingArea) return null;
              return (
                <div className="journal-card rounded-2xl p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[var(--ink-primary)]">
                      调整「{editingArea.name}」颜色
                    </span>
                    <button
                      type="button"
                      onClick={() => setEditingAreaId(null)}
                      className="text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                    >
                      完成
                    </button>
                  </div>
                  <AreaColorPalette
                    selectedColor={editingArea.color}
                    onSelect={(palette) =>
                      void upsertArea({
                        id: editingArea.id,
                        name: editingArea.name,
                        ...palette,
                      })
                    }
                  />
                </div>
              );
            })()}
      </section>

      {/* Tier 2: Projects Grid with PARA Active / Archive tabs */}
      <section className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <h2 className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-secondary)]">
            <FolderKanban className="h-3.5 w-3.5 text-[var(--accent)]" />
            项目 Projects ({filteredProjects.length})
          </h2>

          <div className="inline-flex rounded-xl bg-[var(--bg-subtle)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => {
                setProjectTab('active');
                setSelectedProjectId(null);
              }}
              className={`rounded-lg px-2.5 py-1 font-medium transition ${
                projectTab === 'active'
                  ? 'bg-[var(--bg-card)] text-[var(--accent)] shadow-xs'
                  : 'text-[var(--ink-secondary)]'
              }`}
            >
              推进中 ({activeProjects.filter((p) => !selectedAreaId || p.areaId === selectedAreaId).length})
            </button>
            <button
              type="button"
              onClick={() => {
                setProjectTab('archived');
                setSelectedProjectId(null);
              }}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition ${
                projectTab === 'archived'
                  ? 'bg-[var(--bg-card)] text-[var(--sage)] shadow-xs'
                  : 'text-[var(--ink-secondary)]'
              }`}
            >
              <Archive className="h-3 w-3" />
              已归档 ({archivedProjects.filter((p) => !selectedAreaId || p.areaId === selectedAreaId).length})
            </button>
          </div>
        </div>

        {filteredProjects.length === 0 ? (
          <div className="journal-card rounded-2xl py-8 text-center text-xs text-[var(--ink-muted)]">
            当前领域下暂无项目，点击右上角「新建项目」即可建立阶段性目标。
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {filteredProjects.map((proj) => {
              const area = activeAreas.find((a) => a.id === proj.areaId) ?? null;
              const surface = getAreaCardSurface(area);
              const projItems = activeItems.filter((it) => it.projectId === proj.id);
              const doneCnt = projItems.filter((it) => isItemDone(it, statusMap)).length;
              const pct = projItems.length ? Math.round((doneCnt / projItems.length) * 100) : 0;
              const selected = selectedProjectId === proj.id;
              const meta = PROJECT_STATUS_META[proj.status];

              return (
                <div
                  key={proj.id}
                  onClick={() => setSelectedProjectId(selected ? null : proj.id)}
                  style={{
                    backgroundColor: surface.bg,
                    borderColor: selected ? surface.accent : surface.border,
                  }}
                  className={`cursor-pointer rounded-2xl border p-4 space-y-3 transition hover:shadow-sm ${
                    selected ? 'ring-2' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-[11px]">
                        {area && (
                          <span
                            className="rounded-full px-2 py-0.5 font-medium"
                            style={{ backgroundColor: `${area.color}20`, color: area.color }}
                          >
                            {area.name}
                          </span>
                        )}
                        <select
                          value={proj.status}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            void upsertProject({
                              ...proj,
                              status: e.target.value as ProjectStatus,
                            })
                          }
                          className="rounded-full bg-[var(--bg-card)]/85 px-2 py-0.5 text-[10.5px] font-medium focus:outline-none"
                          style={{ color: meta.color }}
                        >
                          <option value="planned">计划中</option>
                          <option value="active">推进中</option>
                          <option value="on_hold">暂搁置</option>
                          <option value="completed">已完成</option>
                        </select>
                      </div>
                      <h3 className="mt-1.5 text-sm font-bold text-[var(--ink-primary)] truncate">
                        {proj.name}
                      </h3>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (projectTab === 'archived') {
                            void unarchiveProject(proj);
                          } else {
                            void archiveProject(proj);
                          }
                          if (selectedProjectId === proj.id) setSelectedProjectId(null);
                        }}
                        className="rounded-lg p-1 text-[var(--ink-muted)] hover:text-[var(--sage)]"
                        title={projectTab === 'archived' ? '取消归档' : '归档项目'}
                      >
                        <Archive className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void deleteProject(proj);
                          if (selectedProjectId === proj.id) setSelectedProjectId(null);
                        }}
                        className="rounded-lg p-1 text-[var(--ink-muted)] hover:text-[var(--rose)]"
                        title="移入回收站（可撤销）"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Progress bar */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-[var(--ink-secondary)] tabular-nums">
                      <span>
                        任务进度：{doneCnt}/{projItems.length} ({pct}%)
                      </span>
                      {proj.targetDate && (
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="h-3 w-3" /> {proj.targetDate}
                        </span>
                      )}
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-[var(--bg-card)]/85">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${pct}%`, backgroundColor: surface.accent }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Focused Project Detail Workspace when a Project is selected */}
      {selectedProject && (() => {
        const pArea = activeAreas.find((a) => a.id === selectedProject.areaId) ?? null;
        const pSurface = getAreaCardSurface(pArea);
        const daysLeft = selectedProject.targetDate
          ? diffDays(today, selectedProject.targetDate)
          : null;
        return (
          <section
            style={{ backgroundColor: pSurface.bg, borderColor: pSurface.border }}
            className="rounded-3xl border p-5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <FolderKanban className="h-4 w-4" style={{ color: pSurface.accent }} />
                <input
                  type="text"
                  value={projNameDraft}
                  onCompositionStart={() => {
                    projComposingRef.current = true;
                  }}
                  onCompositionEnd={(e) => {
                    projComposingRef.current = false;
                    setProjNameDraft(e.currentTarget.value);
                    scheduleProjectDraftSave(e.currentTarget.value, projNotesDraft);
                  }}
                  onChange={(e) => {
                    const val = e.target.value;
                    setProjNameDraft(val);
                    if (!projComposingRef.current) {
                      scheduleProjectDraftSave(val, projNotesDraft);
                    }
                  }}
                  onBlur={flushProjectDraftSave}
                  className="bg-transparent text-base font-bold text-[var(--ink-primary)] focus:outline-none"
                />
                {daysLeft !== null && selectedProject.status !== 'completed' && (
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium tabular-nums ${
                      daysLeft < 0
                        ? 'bg-[var(--rose-soft)] text-[var(--rose)]'
                        : 'bg-[var(--bg-card)]/90 text-[var(--ink-secondary)]'
                    }`}
                  >
                    {daysLeft < 0 ? `超目标 ${-daysLeft} 天` : daysLeft === 0 ? '今天截止' : `距目标还有 ${daysLeft} 天`}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  value={selectedProject.areaId ?? ''}
                  onChange={(e) =>
                    void upsertProject({
                      ...selectedProject,
                      areaId: e.target.value || null,
                    })
                  }
                  className="rounded-xl bg-[var(--bg-card)]/90 border border-[var(--border-warm)] px-2.5 py-1"
                >
                  <option value="">无领域</option>
                  {activeAreas.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  value={selectedProject.targetDate ?? ''}
                  onChange={(e) =>
                    void upsertProject({
                      ...selectedProject,
                      targetDate: e.target.value || null,
                    })
                  }
                  className="rounded-xl bg-[var(--bg-card)]/90 border border-[var(--border-warm)] px-2 py-1"
                  title="项目目标日（同步显示在日历节点上）"
                />
              </div>
            </div>

            <textarea
              rows={2}
              value={projNotesDraft}
              onCompositionStart={() => {
                projComposingRef.current = true;
              }}
              onCompositionEnd={(e) => {
                projComposingRef.current = false;
                setProjNotesDraft(e.currentTarget.value);
                scheduleProjectDraftSave(projNameDraft, e.currentTarget.value);
              }}
              onChange={(e) => {
                const val = e.target.value;
                setProjNotesDraft(val);
                if (!projComposingRef.current) {
                  scheduleProjectDraftSave(projNameDraft, val);
                }
              }}
              onBlur={flushProjectDraftSave}
              placeholder="写下项目背景、交付标准或关键节点说明（停顿自动保存）..."
              className="w-full rounded-2xl bg-[var(--bg-card)]/85 border border-[var(--border-warm)] px-3.5 py-2 text-xs leading-relaxed text-[var(--ink-primary)] focus:outline-none"
            />
          </section>
        );
      })()}

      {/* Tier 3: Filtered Tasks under selected Area or Project */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-xs font-semibold text-[var(--ink-secondary)]">
            {selectedProjectId
              ? `项目下属事项 (${visibleTasks.length})`
              : selectedAreaId
                ? `该领域全部事项 (${visibleTasks.length})`
                : `全部事项 (${visibleTasks.length})`}
          </h2>
          <button
            type="button"
            onClick={() =>
              void openNewItemDrawer({
                startDate: today,
                dueDate: today,
                areaId: selectedAreaId,
                projectId: selectedProjectId,
              })
            }
            className="inline-flex items-center gap-1 rounded-xl bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--accent)] hover:bg-[var(--bg-hover)]"
          >
            <Plus className="h-3.5 w-3.5" /> 在此新建事项
          </button>
        </div>

        <div className="space-y-2">
          {visibleTasks.length === 0 ? (
            <div className="journal-card rounded-2xl py-8 text-center text-xs text-[var(--ink-muted)]">
              暂无事项。
            </div>
          ) : (
            visibleTasks.map((it) => <ItemRow key={it.id} item={it} showPostpone />)
          )}
        </div>
      </section>
    </div>
  );
};
