// Aufruf: node --test tests/protocol.test.mjs   (nutzt das TypeScript aus ../pxt-microbit)
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"

const require = createRequire(import.meta.url)
let ts
try {
    ts = require("typescript") // in GitHub Actions kommt es mit "pxt target microbit"
} catch {
    ts = require("../../pxt-microbit/node_modules/typescript")
}
const quelle = readFileSync(new URL("../protocol.ts", import.meta.url), "utf8")
const js = ts.transpileModule(quelle, { compilerOptions: { target: "ES2017" } }).outputText
const p = new Function(js + "\nreturn PlanetX_IOT")()

test("escapeAt maskiert Anführungszeichen und Komma, aber nicht den Backslash", () => {
    assert.equal(p.escapeAt('a"b,c\\d'), 'a\\"b\\,c\\d')
})
test("escapeAt lässt keinen Zeilenumbruch durch", () => {
    assert.equal(p.escapeAt("a\r\nAT+RST"), "a  AT+RST")
})
test("parseSubRecv behält Kommas und Anführungszeichen", () => {
    assert.deepEqual(p.parseSubRecv('+MQTTSUBRECV:0,"t/a",5,1,2,3\r'), { topic: "t/a", message: "1,2,3" })
    assert.deepEqual(p.parseSubRecv('+MQTTSUBRECV:0,"t/a",5,a"b\\c'), { topic: "t/a", message: 'a"b\\c' })
})
test("parseSubRecv nimmt leere Nachricht und Umlaute an", () => {
    assert.deepEqual(p.parseSubRecv('+MQTTSUBRECV:0,"t",0,\r'), { topic: "t", message: "" })
    assert.deepEqual(p.parseSubRecv('+MQTTSUBRECV:0,"t",7,zurück\r'), { topic: "t", message: "zurück" })
})
test("parseSubRecv liefert bei unvollständiger Zeile null", () => {
    for (const z of ["", "OK", "+MQTTSUBRECV:0", '+MQTTSUBRECV:0,"t/a', '+MQTTSUBRECV:0,"t/a",5', '+MQTTSUBRECV:0,"t/a",x,abc', '+MQTTSUBRECV:0,"t/a",3,10'])
        assert.equal(p.parseSubRecv(z), null, z)
})
test("buildPublish", () => {
    assert.equal(p.buildPublish("t/a", "1,5", 1, true), 'AT+MQTTPUB=0,"t/a","1\\,5",1,1')
    assert.equal(p.buildPublish("t/a", "x", 0, false), 'AT+MQTTPUB=0,"t/a","x",0,0')
})
test("buildPublish begrenzt auf 255 Byte, Umlaute zählen doppelt", () => {
    const rest = 'AT+MQTTPUB=0,"t","",0,0'.length
    assert.equal(p.buildPublish("t", "x".repeat(255 - rest), 0, false).length, 255)
    assert.equal(p.buildPublish("t", "x".repeat(256 - rest), 0, false), null)
    assert.equal(p.buildPublish("t", "ü".repeat(130), 0, false), null)
})
test("buildConnect sendet 1 für neu verbinden", () => {
    assert.equal(p.buildConnect("192.168.1.2", 1883, true), 'AT+MQTTCONN=0,"192.168.1.2",1883,1')
    assert.equal(p.buildConnect("192.168.1.2", 1883, false), 'AT+MQTTCONN=0,"192.168.1.2",1883,0')
})
