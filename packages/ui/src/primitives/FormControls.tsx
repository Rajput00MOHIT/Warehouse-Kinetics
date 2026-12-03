import type {
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';
import { cn } from '../utils/cn.js';

export interface FormFieldProps {
  id: string;
  label: string;
  required?: boolean;
  helperText?: string;
  error?: string;
  children: ReactNode;
}

export function FormField({
  id,
  label,
  required = false,
  helperText,
  error,
  children,
}: FormFieldProps) {
  return (
    <div className="ops-field">
      <label htmlFor={id} className="ops-label">
        {label}
        {required ? <span className="ops-label-required">*</span> : null}
      </label>
      {children}
      {error ? (
        <span className="ops-error-text" role="alert">
          {error}
        </span>
      ) : helperText ? (
        <span className="ops-helper-text">{helperText}</span>
      ) : null}
    </div>
  );
}

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
  leftIcon?: ReactNode;
}

export function Input({ hasError = false, leftIcon, className, ...props }: InputProps) {
  if (leftIcon) {
    return (
      <div className="ops-input-wrap">
        <span className="ops-input-icon" aria-hidden="true">
          {leftIcon}
        </span>
        <input
          className={cn(
            'ops-input',
            'ops-input--with-icon',
            hasError && 'ops-input--error',
            className,
          )}
          aria-invalid={hasError || undefined}
          {...props}
        />
      </div>
    );
  }

  return (
    <input
      className={cn('ops-input', hasError && 'ops-input--error', className)}
      aria-invalid={hasError || undefined}
      {...props}
    />
  );
}

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  hasError?: boolean;
}

export function Textarea({ hasError = false, className, ...props }: TextareaProps) {
  return (
    <textarea
      className={cn('ops-textarea', hasError && 'ops-textarea--error', className)}
      aria-invalid={hasError || undefined}
      {...props}
    />
  );
}

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  hasError?: boolean;
  options: SelectOption[];
}

export function Select({ hasError = false, options, className, ...props }: SelectProps) {
  return (
    <select
      className={cn('ops-select', hasError && 'ops-select--error', className)}
      aria-invalid={hasError || undefined}
      {...props}
    >
      {options.map((opt) => (
        <option key={opt.value} value={opt.value} disabled={opt.disabled}>
          {opt.label}
        </option>
      ))}
    </select>
  );
}

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: string;
}

export function Checkbox({ label, className, ...props }: CheckboxProps) {
  return (
    <label className="ops-checkbox-row">
      <input type="checkbox" className={cn('ops-checkbox', className)} {...props} />
      <span>{label}</span>
    </label>
  );
}

export interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  label: string;
}

export function Switch({ checked, onCheckedChange, disabled = false, label }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn('ops-switch', checked && 'ops-switch--checked')}
    >
      <span className="ops-switch-thumb" />
    </button>
  );
}
