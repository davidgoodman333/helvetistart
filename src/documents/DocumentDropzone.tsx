// Where a document is dropped or chosen for upload.

import { useRef, useState } from "react";
import { DOCUMENT_ACCEPT, MAX_DOCUMENT_MB } from "../lib/api";

/** Drop zone + file picker for documents. */
export default function DocumentDropzone({ onFiles, disabled }: { onFiles: (files: FileList) => void; disabled: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  return (
    <div
      className={`document-dropzone ${dragging ? "dragging" : ""} ${disabled ? "disabled" : ""}`}
      onDragOver={(event) => {
        event.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        if (!disabled && event.dataTransfer.files.length) onFiles(event.dataTransfer.files);
      }}
    >
      <p>
        <strong>Drop files here</strong> or{" "}
        <button type="button" disabled={disabled} onClick={() => input.current?.click()}>
          choose files
        </button>
      </p>
      <small>
        PDF, photo (JPG, PNG) or text file, up to {MAX_DOCUMENT_MB} MB. For a paper letter, a phone photo works.
      </small>
      <small>Demo version: please use a sample, not a real ID or a letter with your personal data.</small>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept={DOCUMENT_ACCEPT}
        onChange={(event) => {
          if (event.target.files?.length) onFiles(event.target.files);
          event.target.value = "";
        }}
      />
    </div>
  );
}
