import { useEffect, useState } from 'react';
import { Download, Eye, FileText, LoaderCircle } from 'lucide-react';
import Modal from './Modal.jsx';
import { fetchAttachmentBlob } from '../adapters/taskBridge.js';

export function taskAttachments(task) {
  if (Array.isArray(task?.resultAttachments)) return task.resultAttachments.filter((item) => item?.key && item?.name);
  if (task?.resultAttachment?.key) return [task.resultAttachment];
  return [];
}

export function formatFileSize(size) {
  const bytes = Number(size) || 0;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace('.', ',')} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

export function AttachmentButtons({ task, onOpen, label = 'Lihat hasil' }) {
  const attachments = taskAttachments(task);
  if (!attachments.length) return null;
  return (
    <div className="attachment-buttons">
      {attachments.map((attachment) => (
        <button
          key={attachment.key}
          type="button"
          className="button attachment-button"
          onClick={() => onOpen(attachment, task)}
        >
          <Eye aria-hidden="true" />
          <span>{label}</span>
          <small>{attachment.name}{attachment.size ? ` · ${formatFileSize(attachment.size)}` : ''}</small>
        </button>
      ))}
    </div>
  );
}

function renderInline(text, keyPrefix) {
  const pattern = /(\*\*[^*]+\*\*|__[^_]+__|\*[^*\n]+\*|_[^_\n]+_|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  const parts = String(text).split(pattern).filter((part) => part !== '');
  return parts.map((part, index) => {
    const key = `${keyPrefix}-${index}`;
    if ((part.startsWith('**') && part.endsWith('**')) || (part.startsWith('__') && part.endsWith('__'))) {
      return <strong key={key}>{renderInline(part.slice(2, -2), key)}</strong>;
    }
    if ((part.startsWith('*') && part.endsWith('*')) || (part.startsWith('_') && part.endsWith('_'))) {
      return <em key={key}>{renderInline(part.slice(1, -1), key)}</em>;
    }
    if (part.startsWith('`') && part.endsWith('`')) return <code key={key}>{part.slice(1, -1)}</code>;
    const link = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (link) {
      const href = link[2].trim();
      if (/^https?:\/\//i.test(href)) {
        return <a key={key} href={href} target="_blank" rel="noreferrer">{renderInline(link[1], key)}</a>;
      }
      return <span key={key}>{renderInline(link[1], key)}</span>;
    }
    return <span key={key}>{part}</span>;
  });
}

const isTableRow = (line) => /^\s*\|.*\|\s*$/.test(line);
const tableCells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim());
const isTableDivider = (line) => isTableRow(line) && tableCells(line).every((cell) => /^:?-{3,}:?$/.test(cell));

/** Parser markdown kecil dan aman: semua isi menjadi teks React, HTML mentah tidak pernah dirender. */
export function MarkdownPreview({ text }) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) { index += 1; continue; }
    if (/^```/.test(line.trim())) {
      const code = [];
      index += 1;
      while (index < lines.length && !/^```/.test(lines[index].trim())) {
        code.push(lines[index]); index += 1;
      }
      index += 1;
      blocks.push(<pre className="markdown-code" key={blocks.length}><code>{code.join('\n')}</code></pre>);
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const level = Math.min(heading[1].length + 1, 6);
      const Tag = `h${level}`;
      blocks.push(<Tag key={blocks.length}>{renderInline(heading[2].trim(), `h-${index}`)}</Tag>);
      index += 1;
      continue;
    }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      blocks.push(<hr key={blocks.length} />);
      index += 1;
      continue;
    }
    if (isTableRow(line) && isTableDivider(lines[index + 1] || '')) {
      const headers = tableCells(line);
      const rows = [];
      index += 2;
      while (index < lines.length && isTableRow(lines[index])) {
        rows.push(tableCells(lines[index])); index += 1;
      }
      blocks.push(
        <div className="markdown-table-wrap" key={blocks.length}>
          <table>
            <thead><tr>{headers.map((cell, cellIndex) => <th key={cellIndex}>{renderInline(cell, `th-${cellIndex}`)}</th>)}</tr></thead>
            <tbody>
              {rows.map((row, rowIndex) => (
                <tr key={rowIndex}>{headers.map((_, cellIndex) => <td key={cellIndex}>{renderInline(row[cellIndex] || '', `td-${rowIndex}-${cellIndex}`)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      const quote = [];
      while (index < lines.length && /^\s*>\s?/.test(lines[index])) {
        quote.push(lines[index].replace(/^\s*>\s?/, '')); index += 1;
      }
      blocks.push(<blockquote key={blocks.length}>{renderInline(quote.join(' '), `q-${index}`)}</blockquote>);
      continue;
    }
    const unordered = /^\s*[-*+]\s+/;
    const ordered = /^\s*\d+[.)]\s+/;
    if (unordered.test(line) || ordered.test(line)) {
      const isOrdered = ordered.test(line);
      const items = [];
      while (index < lines.length && (isOrdered ? ordered : unordered).test(lines[index])) {
        items.push(lines[index].replace(isOrdered ? ordered : unordered, ''));
        index += 1;
        while (index < lines.length && /^\s{2,}\S/.test(lines[index]) && !unordered.test(lines[index]) && !ordered.test(lines[index])) {
          items[items.length - 1] += ` ${lines[index].trim()}`;
          index += 1;
        }
      }
      const ListTag = isOrdered ? 'ol' : 'ul';
      blocks.push(
        <ListTag key={blocks.length}>
          {items.map((item, itemIndex) => <li key={itemIndex}>{renderInline(item, `li-${index}-${itemIndex}`)}</li>)}
        </ListTag>,
      );
      continue;
    }
    const paragraph = [line.trim()];
    index += 1;
    while (index < lines.length && lines[index].trim()
      && !/^(#{1,6})\s+/.test(lines[index])
      && !/^```/.test(lines[index].trim())
      && !unordered.test(lines[index]) && !ordered.test(lines[index])
      && !/^\s*>\s?/.test(lines[index])
      && !(isTableRow(lines[index]) && isTableDivider(lines[index + 1] || ''))) {
      paragraph.push(lines[index].trim()); index += 1;
    }
    blocks.push(<p key={blocks.length}>{renderInline(paragraph.join(' '), `p-${index}`)}</p>);
  }
  return <div className="markdown-preview">{blocks}</div>;
}

function attachmentKind(attachment) {
  if (attachment.kind) return attachment.kind;
  const extension = String(attachment.name || '').toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  if (extension === 'md') return 'markdown';
  if (extension === 'json') return 'json';
  if (['png', 'jpg', 'jpeg', 'webp'].includes(extension)) return 'image';
  if (extension === 'mp4') return 'video';
  if (extension === 'pdf') return 'pdf';
  return 'text';
}

export function AttachmentPreviewModal({ selection, backendConfig, onClose }) {
  const attachment = selection?.attachment || null;
  const [state, setState] = useState({ status: 'idle', text: '', url: '', error: '' });

  useEffect(() => {
    if (!attachment) {
      setState({ status: 'idle', text: '', url: '', error: '' });
      return undefined;
    }
    let cancelled = false;
    let objectUrl = '';
    setState({ status: 'loading', text: '', url: '', error: '' });
    fetchAttachmentBlob(backendConfig, attachment.key)
      .then(async (blob) => {
        const kind = attachmentKind(attachment);
        if (['markdown', 'text', 'json'].includes(kind)) {
          const raw = await blob.text();
          let text = raw;
          if (kind === 'json') {
            try { text = JSON.stringify(JSON.parse(raw), null, 2); } catch { text = raw; }
          }
          objectUrl = URL.createObjectURL(blob);
          if (!cancelled) setState({ status: 'ready', text, url: objectUrl, error: '' });
        } else {
          objectUrl = URL.createObjectURL(blob);
          if (!cancelled) setState({ status: 'ready', text: '', url: objectUrl, error: '' });
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setState({
            status: 'error', text: '', url: '',
            error: error.message || 'Lampiran hasil belum bisa dimuat. Login ulang atau coba lagi.',
          });
        }
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attachment, backendConfig]);

  if (!attachment) return null;
  const kind = attachmentKind(attachment);
  return (
    <Modal
      open
      wide
      className="modal-attachment-preview"
      title="Hasil tugas"
      description={`${selection.task?.title || 'Lampiran hasil'} · ${attachment.name}${attachment.size ? ` · ${formatFileSize(attachment.size)}` : ''}`}
      onClose={onClose}
    >
      <div className="attachment-preview">
        <div className="attachment-preview-actions">
          <span><FileText aria-hidden="true" />{attachment.name}</span>
          {state.url ? (
            <a className="button" href={state.url} download={attachment.name}>
              <Download aria-hidden="true" />Unduh
            </a>
          ) : null}
        </div>
        {state.status === 'loading' ? (
          <p className="attachment-preview-state" role="status">
            <LoaderCircle className="send-spinner" aria-hidden="true" />Memuat hasil…
          </p>
        ) : null}
        {state.status === 'error' ? (
          <div className="attachment-preview-state attachment-preview-error" role="alert">
            <strong>Hasil belum bisa dibuka.</strong>
            <p>{state.error}</p>
          </div>
        ) : null}
        {state.status === 'ready' && kind === 'markdown' ? <MarkdownPreview text={state.text} /> : null}
        {state.status === 'ready' && (kind === 'text' || kind === 'json') ? (
          <pre className="attachment-text-preview">{state.text}</pre>
        ) : null}
        {state.status === 'ready' && kind === 'image' ? (
          <img className="attachment-image-preview" src={state.url} alt={attachment.name} />
        ) : null}
        {state.status === 'ready' && kind === 'video' ? (
          <video className="attachment-video-preview" src={state.url} poster={`${import.meta.env.BASE_URL}logo-tahukah-pikiran.svg`} controls playsInline preload="metadata" />
        ) : null}
        {state.status === 'ready' && kind === 'pdf' ? (
          <object className="attachment-pdf-preview" data={state.url} type="application/pdf" aria-label={attachment.name}>
            <p>PDF tidak bisa ditampilkan di browser ini. Gunakan tombol Unduh.</p>
          </object>
        ) : null}
      </div>
    </Modal>
  );
}
