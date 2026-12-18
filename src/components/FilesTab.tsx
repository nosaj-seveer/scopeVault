import React, { useEffect, useState } from 'react';
import {
  Folder,
  FolderOpen,
  FileText,
  Image as ImageIcon,
  RefreshCw,
  Download,
} from 'lucide-react';
import { formatBytes } from '../lib/playbooks';
import type { Engagement, FileTreeNode } from '../types';

interface FilesTabProps {
  engagement: Engagement;
}

function isImagePath(relPath: string): boolean {
  return /\.(png|jpg|jpeg|webp)$/i.test(relPath);
}

export function FilesTab({ engagement }: FilesTabProps) {
  const [tree, setTree] = useState<FileTreeNode[]>([]);
  const [loadingTree, setLoadingTree] = useState(true);
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({
    logs: true,
    commands: true,
    screenshots: true,
    reports: true,
  });

  const [selectedPath, setSelectedPath] = useState<string>('README.md');
  const [fileContent, setFileContent] = useState<string>('');
  const [loadingFile, setLoadingFile] = useState(false);

  const fetchTree = async () => {
    setLoadingTree(true);
    try {
      const res = await fetch(`/api/engagements/${encodeURIComponent(engagement.id)}/files`);
      const data = await res.json();
      if (res.ok) {
        setTree(data.tree || []);
      }
    } finally {
      setLoadingTree(false);
    }
  };

  const openFile = async (relPath: string) => {
    setSelectedPath(relPath);
    if (isImagePath(relPath)) {
      setFileContent('');
      return;
    }
    setLoadingFile(true);
    try {
      const res = await fetch(
        `/api/engagements/${encodeURIComponent(engagement.id)}/file-content?path=${encodeURIComponent(relPath)}`
      );
      const data = await res.json();
      if (res.ok) {
        setFileContent(data.content ?? '');
      } else {
        setFileContent(data.error || 'Unable to load file.');
      }
    } finally {
      setLoadingFile(false);
    }
  };

  useEffect(() => {
    void fetchTree();
    void openFile('README.md');
  }, [engagement.id]);

  const toggleDir = (relPath: string) => {
    setExpandedDirs((prev) => ({ ...prev, [relPath]: !prev[relPath] }));
  };

  const renderNodes = (nodes: FileTreeNode[], depth = 0) => {
    return nodes.map((node) => {
      if (node.type === 'directory') {
        const isOpen = Boolean(expandedDirs[node.relativePath]);
        return (
          <div key={node.relativePath}>
            <button
              type="button"
              onClick={() => toggleDir(node.relativePath)}
              style={{ paddingLeft: `${12 + depth * 14}px` }}
              className="w-full flex items-center justify-between gap-2 py-1.5 pr-3 text-xs text-[#CBD5E1] hover:bg-[#172030] rounded-md transition-colors"
            >
              <span className="flex items-center gap-2 min-w-0">
                {isOpen ? (
                  <FolderOpen className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                ) : (
                  <Folder className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                )}
                <span className="font-mono truncate">{node.name}/</span>
              </span>
              <span className="text-[11px] font-mono text-[#64748B] shrink-0">
                {node.children?.length ?? 0}
              </span>
            </button>
            {isOpen && node.children && renderNodes(node.children, depth + 1)}
          </div>
        );
      }

      const active = selectedPath === node.relativePath;
      const isImg = isImagePath(node.relativePath);
      return (
        <button
          key={node.relativePath}
          type="button"
          onClick={() => void openFile(node.relativePath)}
          style={{ paddingLeft: `${12 + depth * 14}px` }}
          className={`w-full flex items-center justify-between gap-2 py-1.5 pr-3 text-xs rounded-md transition-colors ${
            active
              ? 'bg-blue-600/15 text-white'
              : 'text-[#94A3B8] hover:text-[#E6EDF3] hover:bg-[#172030]'
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            {isImg ? (
              <ImageIcon className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            ) : (
              <FileText className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
            )}
            <span className="font-mono truncate">{node.name}</span>
          </span>
          <span className="text-[11px] font-mono tabular-nums text-[#64748B] shrink-0">
            {formatBytes(node.sizeBytes)}
          </span>
        </button>
      );
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[#E6EDF3]">Engagement Directory Explorer</h2>
          <p className="text-xs font-mono text-[#8B98A9] mt-0.5">
            Root path: {engagement.directoryPath}/
          </p>
        </div>
        <button
          type="button"
          onClick={() => void fetchTree()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#111722] hover:bg-[#192233] border border-[#253042] rounded-lg text-xs text-[#CBD5E1]"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh Tree
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-4 bg-[#111722] border border-[#232E41] rounded-xl p-3 max-h-[600px] overflow-auto">
          {loadingTree ? (
            <div className="p-4 text-xs text-[#64748B]">Reading directory tree...</div>
          ) : tree.length === 0 ? (
            <div className="p-4 text-xs text-[#64748B]">Directory is empty.</div>
          ) : (
            <div className="space-y-0.5">{renderNodes(tree)}</div>
          )}
        </div>

        <div className="lg:col-span-8 bg-[#111722] border border-[#232E41] rounded-xl overflow-hidden">
          <div className="flex items-center justify-between gap-3 px-4 py-3 bg-[#151C2A] border-b border-[#232E41]">
            <span className="font-mono text-xs text-[#E6EDF3] truncate">
              {engagement.directoryPath}/{selectedPath}
            </span>
            {selectedPath && (
              <a
                href={`/api/engagements/${encodeURIComponent(
                  engagement.id
                )}/file-content?path=${encodeURIComponent(selectedPath)}&download=1`}
                download
                className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#0B0F17] border border-[#253042] rounded text-xs text-[#CBD5E1] hover:text-white whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Download
              </a>
            )}
          </div>

          <div className="p-4 bg-[#090D14] min-h-[420px] max-h-[560px] overflow-auto">
            {isImagePath(selectedPath) ? (
              <img
                src={`/api/engagements/${encodeURIComponent(
                  engagement.id
                )}/file-content?path=${encodeURIComponent(selectedPath)}`}
                alt={selectedPath}
                className="max-w-full h-auto mx-auto rounded border border-[#232E41]"
                referrerPolicy="no-referrer"
              />
            ) : loadingFile ? (
              <div className="text-xs font-mono text-[#64748B]">Loading file contents...</div>
            ) : (
              <pre className="font-mono text-xs leading-relaxed text-[#CBD5E1] whitespace-pre-wrap break-words">
                {fileContent}
              </pre>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
