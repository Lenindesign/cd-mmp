import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import './MarketFilterSelect.css';

export interface MarketFilterOption {
  value: string;
  label: string;
  indicatorTone?: 'below' | 'within' | 'above' | 'limited';
}

interface MarketFilterSelectProps {
  label: string;
  value: string;
  options: MarketFilterOption[];
  onChange: (value: string) => void;
  className?: string;
  multiple?: boolean;
}

export default function MarketFilterSelect({ label, value, options, onChange, className, multiple = false }: MarketFilterSelectProps) {
  const triggerId = useId();
  const labelId = `${triggerId}-label`;
  const listboxId = `${triggerId}-listbox`;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listboxRef = useRef<HTMLDivElement>(null);
  const typeaheadRef = useRef('');
  const typeaheadTimerRef = useRef<number | undefined>(undefined);
  const selectedValues = multiple && value !== 'all' ? value.split(',') : value === 'all' ? [] : [value];
  const selectedIndex = Math.max(0, options.findIndex((option) => selectedValues.includes(option.value)));
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(selectedIndex);
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({ visibility: 'hidden' });
  const selectedOption = options[selectedIndex] ?? options[0];
  const selectedLabel = multiple
    ? selectedValues.length ? options.filter((option) => selectedValues.includes(option.value)).map((option) => option.label).join(' + ') : options[0]?.label
    : selectedOption?.label;

  const positionMenu = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const spaceAbove = rect.top - 8;
    const openAbove = spaceBelow < Math.min(240, options.length * 36 + 8) && spaceAbove > spaceBelow;
    const availableHeight = Math.max(96, Math.min(280, openAbove ? spaceAbove : spaceBelow));
    const listbox = listboxRef.current;
    const firstOption = listbox?.querySelector<HTMLElement>('.market-filter-select__option');
    const optionStyle = firstOption ? window.getComputedStyle(firstOption) : null;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (context && optionStyle) context.font = optionStyle.font;
    const widestOption = options.reduce((width, option) => {
      const labelWidth = context?.measureText(option.label).width ?? option.label.length * 7;
      return Math.max(width, labelWidth + (option.indicatorTone ? 16 : 0) + (multiple ? 25 : 0));
    }, 0);
    const horizontalChrome = firstOption && listbox
      ? Number.parseFloat(optionStyle?.paddingLeft ?? '0') + Number.parseFloat(optionStyle?.paddingRight ?? '0')
        + Number.parseFloat(window.getComputedStyle(listbox).paddingLeft) + Number.parseFloat(window.getComputedStyle(listbox).paddingRight) + 2
      : 30;
    const menuWidth = Math.min(Math.max(rect.width, Math.ceil(widestOption + horizontalChrome)), window.innerWidth - 16);
    setMenuStyle({
      position: 'fixed',
      left: Math.max(8, Math.min(rect.left, window.innerWidth - menuWidth - 8)),
      width: menuWidth,
      maxHeight: availableHeight,
      ...(openAbove ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }),
      visibility: 'visible',
    });
  }, [multiple, options]);

  useLayoutEffect(() => {
    if (!isOpen) return;
    positionMenu();
  }, [isOpen, positionMenu]);

  useEffect(() => {
    if (!isOpen) return;

    const closeOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!triggerRef.current?.contains(target) && !listboxRef.current?.contains(target)) setIsOpen(false);
    };
    const reposition = () => positionMenu();
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [isOpen, positionMenu]);

  useEffect(() => {
    if (!isOpen) return;
    listboxRef.current?.querySelector<HTMLElement>(`[data-option-index="${activeIndex}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, isOpen]);

  useEffect(() => () => window.clearTimeout(typeaheadTimerRef.current), []);

  const open = (index = selectedIndex) => {
    setActiveIndex(index);
    setIsOpen(true);
  };

  const choose = (index: number) => {
    const option = options[index];
    if (!option) return;
    if (multiple) {
      if (option.value === 'all') {
        onChange('all');
      } else {
        const next = new Set(selectedValues);
        if (next.has(option.value)) next.delete(option.value);
        else next.add(option.value);
        onChange(options.filter((item) => next.has(item.value)).map((item) => item.value).join(',') || 'all');
      }
      setActiveIndex(index);
      return;
    }
    onChange(option.value);
    setIsOpen(false);
    triggerRef.current?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!isOpen) {
        open(event.key === 'ArrowDown' ? selectedIndex : Math.max(0, selectedIndex - 1));
        return;
      }
      setActiveIndex((index) => (index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
      return;
    }

    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      if (!isOpen) setIsOpen(true);
      setActiveIndex(event.key === 'Home' ? 0 : options.length - 1);
      return;
    }

    if (event.key === 'Escape' && isOpen) {
      event.preventDefault();
      setIsOpen(false);
      return;
    }

    if ((event.key === 'Enter' || event.key === ' ') && isOpen) {
      event.preventDefault();
      choose(activeIndex);
      return;
    }

    if (event.key.length === 1 && !event.altKey && !event.ctrlKey && !event.metaKey) {
      typeaheadRef.current += event.key.toLocaleLowerCase();
      window.clearTimeout(typeaheadTimerRef.current);
      typeaheadTimerRef.current = window.setTimeout(() => { typeaheadRef.current = ''; }, 600);
      const matchIndex = options.findIndex((option) => option.label.toLocaleLowerCase().startsWith(typeaheadRef.current));
      if (matchIndex >= 0) {
        setActiveIndex(matchIndex);
        if (!isOpen) setIsOpen(true);
      }
    }
  };

  return (
    <div className={`market-filter-select${className ? ` ${className}` : ''}`}>
      <span id={labelId} className="market-filter-select__label">{label}</span>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        className="market-filter-select__trigger"
        role="combobox"
        aria-labelledby={`${labelId} ${triggerId}-value`}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={listboxId}
        aria-activedescendant={isOpen ? `${listboxId}-option-${activeIndex}` : undefined}
        onClick={() => (isOpen ? setIsOpen(false) : open())}
        onKeyDown={handleKeyDown}
      >
        <span id={`${triggerId}-value`} className="market-filter-select__value">{selectedLabel ?? ''}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {isOpen && createPortal(
        <div
          ref={listboxRef}
          id={listboxId}
          className="market-filter-select__listbox"
          role="listbox"
          aria-multiselectable={multiple || undefined}
          aria-labelledby={labelId}
          style={menuStyle}
        >
          {options.map((option, index) => {
            const isSelected = multiple
              ? option.value === 'all' ? selectedValues.length === 0 : selectedValues.includes(option.value)
              : option.value === value;
            return (
              <button
                key={option.value}
                id={`${listboxId}-option-${index}`}
                type="button"
                role="option"
                aria-selected={isSelected}
                data-option-index={index}
                className={`market-filter-select__option${isSelected ? ' is-selected' : ''}${multiple ? ' market-filter-select__option--multiple' : ''}${index === activeIndex ? ' is-active' : ''}`}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => choose(index)}
              >
                {multiple && (
                  <span className={`market-filter-select__option-checkbox${isSelected ? ' is-checked' : ''}`} aria-hidden="true">
                    {isSelected && <Check size={12} strokeWidth={3} />}
                  </span>
                )}
                {option.indicatorTone && <span className={`market-filter-select__option-dot market-filter-select__option-dot--${option.indicatorTone}`} aria-hidden="true" />}
                <span>{option.label}</span>
              </button>
            );
          })}
        </div>,
        document.body,
      )}
    </div>
  );
}
