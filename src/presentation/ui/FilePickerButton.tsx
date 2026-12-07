import { useRef } from 'react';
import type { ChangeEvent, ReactNode } from 'react';
import Button from './Button';

// 파일 선택 버튼 — 숨긴 file input을 공용 Button으로 열어 화면에서 기본 input 태그를 직접 쓰지 않게 한다.
export default function FilePickerButton({
  accept,
  disabled,
  size = 'sm',
  variant = 'default',
  ariaLabel,
  onSelectFile,
  children,
}: {
  accept?: string;
  disabled?: boolean;
  size?: 'md' | 'sm' | 'xs';
  variant?: 'default' | 'primary' | 'ghost' | 'accent' | 'danger';
  ariaLabel?: string;
  onSelectFile: (file: File) => void;
  children: ReactNode;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) onSelectFile(file);
  };

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        disabled={disabled}
        onChange={handleChange}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
      />
      <Button
        type="button"
        size={size}
        variant={variant}
        disabled={disabled}
        aria-label={ariaLabel}
        onClick={() => inputRef.current?.click()}
      >
        {children}
      </Button>
    </>
  );
}
