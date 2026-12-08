import { getReportPresentedForm, getReportPresentedFormAttachment } from './api-client';

const CONTENT_TYPE_EXTENSIONS = {
  'application/pdf': '.pdf',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'text/plain': '.txt',
  'text/html': '.html'
};

const normalizeContentType = (contentType) => String(contentType || '').split(';')[0].trim().toLowerCase();

const extensionForContentType = (contentType) => CONTENT_TYPE_EXTENSIONS[normalizeContentType(contentType)] || '';

const sanitizeReportId = (reportId) => String(reportId || '').replace(/[^a-zA-Z0-9._-]/g, '_');

const buildAttachmentFilename = (reportId, attachment, contentType, index, total) => {
  const suffix = total > 1 ? `-${index + 1}` : '';
  return `${sanitizeReportId(reportId)}${suffix}${extensionForContentType(contentType || attachment?.contentType)}`;
};

const triggerFileDownload = (blob, contentType, fallbackContentType, filename) => {
  const rawType = contentType || fallbackContentType || blob?.type || 'application/octet-stream';
  const resolvedType = rawType.split(';')[0].trim();
  // Only wrap when the blob's own type differs: it is what the browser reports back as its MIME type
  const downloadBlob = blob?.type === resolvedType ? blob : new Blob([blob], { type: resolvedType });
  const url = URL.createObjectURL(downloadBlob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Deferred: Safari and Firefox may still be reading the blob when the anchor is gone
  setTimeout(() => URL.revokeObjectURL(url), 60000);
};

const formatAttachmentLabel = (attachment, index) => {
  return attachment?.contentType
    ? `Attachment ${index + 1} (${attachment.contentType})`
    : `Attachment ${index + 1}`;
};

// Gateway errors answer with an HTML page, whose markup is useless as a user-facing message
const formatErrorMessage = (err, fallback) => {
  if (String(err?.message ?? '').trimStart().startsWith('<')) {
    return err?.status ? `The server did not answer (HTTP ${err.status}).` : fallback;
  }
  return err?.message || fallback;
};

export default ({ reportId }) => ({
  pdfReportId: reportId,
  pdfLoading: false,
  pdfDownloadingId: null,
  pdfAttachments: [],
  pdfNotFound: false,
  pdfError: null,
  pdfSessionExpired: false,

  get pdfBusy() {
    return this.pdfLoading || this.pdfDownloadingId !== null;
  },

  get pdfPanelOpen() {
    return this.pdfNotFound || this.pdfSessionExpired || Boolean(this.pdfError) || this.pdfAttachments.length > 1;
  },

  async pdfDownload() {
    if (!this.pdfReportId || this.pdfBusy) return;
    this.pdfNotFound = false;
    this.pdfError = null;
    this.pdfSessionExpired = false;
    this.pdfAttachments = [];
    this.pdfLoading = true;
    try {
      const attachments = await getReportPresentedForm(this.pdfReportId);
      if (!Array.isArray(attachments) || attachments.length === 0) {
        this.pdfNotFound = true;
        return;
      }
      // Entries without an id cannot be fetched: ignore them rather than fail the whole listing
      const valid = attachments.filter((attachment) => Boolean(attachment?.id));
      if (valid.length === 0) {
        this.pdfError = 'Invalid attachment list returned by the server.';
        return;
      }
      // A single attachment downloads right away: a panel with one link would add a click
      if (valid.length === 1) {
        this.pdfLoading = false;
        await this.pdfDownloadAttachment(valid[0], 0, { treatNotFoundAsEmpty: true });
        return;
      }
      this.pdfAttachments = valid;
    } catch (err) {
      if (err.status === 404) this.pdfNotFound = true;
      else if (err.status === 401 || err.status === 403) this.pdfSessionExpired = true;
      else this.pdfError = formatErrorMessage(err, 'Failed to load report attachments.');
    } finally {
      this.pdfLoading = false;
    }
  },

  async pdfDownloadAttachment(attachment, index = 0, { treatNotFoundAsEmpty = false } = {}) {
    if (!this.pdfReportId || !attachment?.id || this.pdfDownloadingId !== null) return;
    this.pdfNotFound = false;
    this.pdfError = null;
    this.pdfSessionExpired = false;
    this.pdfDownloadingId = attachment.id;
    try {
      const { blob, contentType } = await getReportPresentedFormAttachment(this.pdfReportId, attachment.id);
      const filename = buildAttachmentFilename(
        this.pdfReportId,
        attachment,
        contentType,
        index,
        this.pdfAttachments.length || 1
      );
      triggerFileDownload(blob, contentType, attachment.contentType, filename);
    } catch (err) {
      // The listing exists but the attachment is gone: same empty state as no PDF stored
      if (err.status === 404 && treatNotFoundAsEmpty) this.pdfNotFound = true;
      else if (err.status === 401 || err.status === 403) this.pdfSessionExpired = true;
      else this.pdfError = formatErrorMessage(err, 'Failed to download attachment.');
    } finally {
      this.pdfDownloadingId = null;
    }
  },

  pdfAttachmentLabel(attachment, index) {
    return formatAttachmentLabel(attachment, index);
  },

  pdfClose() {
    this.pdfAttachments = [];
    this.pdfNotFound = false;
    this.pdfError = null;
    this.pdfSessionExpired = false;
  }
});
