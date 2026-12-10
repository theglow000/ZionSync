import "@testing-library/jest-dom";

// Tests must never reach the live database. In July 2025 test runs wrote fake
// services ("Test Service", "Five Song Service"...) into the real data, and
// their songs showed up as "last sung" for over a year. Tests use the
// in-memory database (src/tests/helpers/memoryMongo.js); the live address is
// removed here even if the shell exported it.
delete process.env.MONGODB_URI;
