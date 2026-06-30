const mongoose = require('mongoose');

// F9 P1-A — the THIN, SWAPPABLE attachment backing-store adapter.
//
// The controller talks ONLY to this module (+ the ChatAttachment model); it never
// touches GridFS, disk paths, or cloud SDKs directly. Storage is GridFS (owner-confirmed,
// self-hosted, no SaaS) over the EXISTING Mongoose connection (mongoose.connection.db) —
// no second client, no extra config. `ChatAttachment.storageKey` holds whatever opaque
// handle this adapter returns from put() (here the GridFS file _id as a hex string), so
// swapping the backing store (GridFS <-> disk <-> cloud) changes ONLY this file and never
// any serialize() shape or the client contract (schema decision #10).
//
// Interface (all storage-agnostic):
//   put(buffer, { filename, contentType }) -> Promise<storageKey:string>
//   getStream(storageKey)                  -> Readable          (download/serve)
//   remove(storageKey)                     -> Promise<void>     (best-effort cascade/GC)

const BUCKET_NAME = 'chatAttachments';

// Build a bucket against the LIVE connection on every call. Cheap (no I/O at
// construction), and it avoids a stale-cache bug across the test harness's
// connect/close cycles (each suite spins its own in-memory replset).
function getBucket() {
    const db = mongoose.connection && mongoose.connection.db;
    if (!db) {
        throw new Error('chatAttachmentStore: no active mongoose connection');
    }
    return new mongoose.mongo.GridFSBucket(db, { bucketName: BUCKET_NAME });
}

function toObjectId(storageKey) {
    return new mongoose.Types.ObjectId(String(storageKey));
}

// BYTES-FIRST write (schema §3C): persist the bytes, THEN the controller inserts the
// ChatAttachment record pointing at the returned storageKey — so a record never points
// at missing bytes. A failed record insert leaves orphaned bytes (harmless, GC-swept).
function put(buffer, { filename, contentType } = {}) {
    return new Promise((resolve, reject) => {
        let bucket;
        try {
            bucket = getBucket();
        } catch (err) {
            return reject(err);
        }
        const uploadStream = bucket.openUploadStream(filename || 'attachment', {
            contentType: contentType || 'application/octet-stream',
        });
        uploadStream.once('error', reject);
        // uploadStream.id is assigned synchronously at open; 'finish' = bytes durable.
        uploadStream.once('finish', () => resolve(uploadStream.id.toString()));
        uploadStream.end(buffer);
    });
}

// Streaming read for the IDOR-gated serve endpoint. The caller pipes this to the
// response AFTER authorizing; an 'error' on this stream (e.g. bytes missing) surfaces to
// the caller, which maps it to 404 (no-leak) when headers have not yet flushed.
function getStream(storageKey) {
    return getBucket().openDownloadStream(toObjectId(storageKey));
}

// Best-effort byte removal for the delete-cascade / orphan GC (schema §3C, §6). Mongo
// does NOT cascade, so this MUST run app-side wherever a message/attachment is hard
// deleted. Swallows errors (already-gone bytes are harmless) so a cascade never fails
// the request that triggered it.
async function remove(storageKey) {
    try {
        await getBucket().delete(toObjectId(storageKey));
    } catch (err) {
        // intentional no-op: best-effort cleanup (GC posture)
    }
}

module.exports = { put, getStream, remove, BUCKET_NAME };
