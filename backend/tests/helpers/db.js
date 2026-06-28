const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

// A REPLICA SET (not a standalone) is required: orderController.updateOrder uses
// mongoose.startSession().withTransaction(), which only works against a replset.
let replset;

async function connect() {
    replset = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(replset.getUri());
}

async function clear() {
    const { collections } = mongoose.connection;
    for (const key of Object.keys(collections)) {
        await collections[key].deleteMany({});
    }
}

async function close() {
    await mongoose.connection.dropDatabase();
    await mongoose.connection.close();
    if (replset) await replset.stop();
}

module.exports = { connect, clear, close };
