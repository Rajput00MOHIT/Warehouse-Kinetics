// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  Button,
  DataTable,
  DropdownMenu,
  StatusBadge,
  TableToolbar,
  ToastProvider,
  Tooltip,
  useToast,
} from '../src/index.js';

function ToastTester() {
  const { pushToast } = useToast();
  return (
    <Button onClick={() => pushToast({ title: 'Saved', description: 'Record updated.', tone: 'success' })}>
      Notify
    </Button>
  );
}

describe('@ops/ui', () => {
  it('renders Button and handles click', () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Save Rule</Button>);
    fireEvent.click(screen.getByRole('button', { name: 'Save Rule' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('renders StatusBadge with text', () => {
    render(<StatusBadge tone="success">Operational</StatusBadge>);
    expect(screen.getByText('Operational')).toBeTruthy();
  });

  it('renders DataTable empty state when rows are empty', () => {
    render(
      <DataTable
        columns={[{ key: 'name', header: 'Name', render: (r: { name: string }) => r.name }]}
        rows={[]}
        getRowKey={(r) => r.name}
        emptyTitle="No rows"
        emptyDescription="Nothing here yet."
      />,
    );
    expect(screen.getByText('No rows')).toBeTruthy();
  });

  it('shows Tooltip on focus and hides on Escape', () => {
    render(
      <Tooltip content="Shortcut: Cmd+K">
        <button type="button">Search</button>
      </Tooltip>,
    );
    const trigger = screen.getByRole('button', { name: 'Search' });
    fireEvent.focus(trigger);
    expect(screen.getByRole('tooltip').textContent).toBe('Shortcut: Cmd+K');
    fireEvent.keyDown(trigger, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('opens DropdownMenu and executes selected item', () => {
    const onSelect = vi.fn();
    render(
      <DropdownMenu
        trigger={<span>Actions</span>}
        items={[{ id: 'edit', label: 'Edit Rule', onSelect }]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Actions menu' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit Rule' }));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('renders ToastProvider notifications via useToast', () => {
    render(
      <ToastProvider>
        <ToastTester />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Notify' }));
    expect(screen.getByText('Saved')).toBeTruthy();
    expect(screen.getByText('Record updated.')).toBeTruthy();
  });

  it('renders TableToolbar and emits search changes', () => {
    const onSearchChange = vi.fn();
    render(<TableToolbar searchValue="" onSearchChange={onSearchChange} searchPlaceholder="Filter" />);
    fireEvent.change(screen.getByPlaceholderText('Filter'), { target: { value: 'CMP' } });
    expect(onSearchChange).toHaveBeenCalledWith('CMP');
  });
});
