import React from 'react';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, ArrowUp, ArrowDown } from 'lucide-react';
import { LiquidToggleSwitch } from './LiquidToggleSwitch';
import { moveSectionByDelta, reorderSectionList } from '../utils/layoutEngine';

export interface SortableSectionItem<T extends string = string> {
  id: T;
  label: string;
  description?: string;
  enabled?: boolean;
  canToggle?: boolean;
}

interface SortableSectionListProps<T extends string> {
  items: SortableSectionItem<T>[];
  onReorder: (nextOrder: T[]) => void;
  onToggle?: (id: T, nextEnabled: boolean) => void;
  compact?: boolean;
  tone?: 'emerald' | 'sky';
}

interface SortableRowProps<T extends string> {
  item: SortableSectionItem<T>;
  index: number;
  total: number;
  compact?: boolean;
  tone: 'emerald' | 'sky';
  onMove: (delta: -1 | 1) => void;
  onToggle?: (nextEnabled: boolean) => void;
}

function SortableRow<T extends string>({
  item,
  index,
  total,
  compact,
  tone,
  onMove,
  onToggle,
}: SortableRowProps<T>) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
  });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 30 : undefined,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`flex items-center justify-between gap-2.5 rounded-2xl border transition-shadow ${
        compact ? 'px-2.5 py-2' : 'px-3 py-2.5'
      } ${
        isDragging
          ? 'liquid-glass-strong border-sky-400/70 shadow-xl scale-[1.02]'
          : 'bg-white/55 dark:bg-slate-900/50 border-white/70 dark:border-sky-200/15'
      }`}
    >
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`Drag to reorder ${item.label}`}
          className="p-1 rounded-full text-slate-400 hover:text-sky-600 dark:hover:text-sky-300 hover:bg-sky-500/10 cursor-grab active:cursor-grabbing shrink-0 touch-none"
        >
          <GripVertical className="w-3.5 h-3.5" />
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] font-mono-num text-slate-400 dark:text-slate-500">
              {index + 1}.
            </span>
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
              {item.label}
            </span>
          </div>
          {item.description && !compact && (
            <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {item.description}
            </p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          disabled={index === 0}
          onClick={() => onMove(-1)}
          aria-label={`Move ${item.label} up`}
          className="p-1 rounded-full text-slate-500 hover:text-sky-700 dark:text-slate-400 dark:hover:text-sky-300 hover:bg-sky-500/10 disabled:opacity-30 cursor-pointer"
        >
          <ArrowUp className="w-3 h-3" />
        </button>
        <button
          type="button"
          disabled={index === total - 1}
          onClick={() => onMove(1)}
          aria-label={`Move ${item.label} down`}
          className="p-1 rounded-full text-slate-500 hover:text-sky-700 dark:text-slate-400 dark:hover:text-sky-300 hover:bg-sky-500/10 disabled:opacity-30 cursor-pointer"
        >
          <ArrowDown className="w-3 h-3" />
        </button>

        {item.canToggle && onToggle && (
          <div className="pl-1">
            <LiquidToggleSwitch
              size="sm"
              tone={tone}
              checked={item.enabled !== false}
              onChange={onToggle}
              ariaLabel={`Toggle ${item.label}`}
            />
          </div>
        )}
      </div>
    </div>
  );
}

export function SortableSectionList<T extends string>({
  items,
  onReorder,
  onToggle,
  compact = false,
  tone = 'emerald',
}: SortableSectionListProps<T>) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const ids = items.map((i) => i.id);

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const nextOrder = reorderSectionList(ids, active.id as T, over.id as T);
    onReorder(nextOrder);
  };

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <div className="space-y-1.5">
          {items.map((item, idx) => (
            <SortableRow
              key={item.id}
              item={item}
              index={idx}
              total={items.length}
              compact={compact}
              tone={tone}
              onMove={(delta) => onReorder(moveSectionByDelta(ids, item.id, delta))}
              onToggle={onToggle ? (next) => onToggle(item.id, next) : undefined}
            />
          ))}
        </div>
      </SortableContext>
    </DndContext>
  );
}
