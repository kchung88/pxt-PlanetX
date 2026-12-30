/**
 * Text helpers for the AT commands of the Wi-Fi module. No hardware access, tested in tests/.
 */
namespace PlanetX_IOT {

    // The module cuts off longer commands.
    const MAX_COMMAND_BYTES = 255

    export interface SubMessage {
        topic: string
        message: string
    }

    function utf8Length(text: string): number {
        let bytes = 0
        for (let i = 0; i < text.length; i++) {
            const code = text.charCodeAt(i)
            bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : 3
        }
        return bytes
    }

    /**
     * Escape text for a quoted AT parameter. A backslash stays as it is:
     * module firmware 1.4.1 would deliver an escaped one twice.
     */
    export function escapeAt(text: string): string {
        let out = ""
        for (let i = 0; i < text.length; i++) {
            const c = text.charAt(i)
            if (c == "\"" || c == ",") {
                out += "\\" + c
            } else if (c == "\r" || c == "\n") {
                out += " "
            } else {
                out += c
            }
        }
        return out
    }

    /**
     * Parse +MQTTSUBRECV:0,"topic",length,message. Returns null for incomplete lines.
     */
    export function parseSubRecv(line: string): SubMessage {
        const start = line.indexOf("+MQTTSUBRECV:")
        if (start < 0) return null
        const topicStart = line.indexOf(",\"", start)
        if (topicStart < 0) return null
        const topicEnd = line.indexOf("\",", topicStart + 2)
        if (topicEnd < 0) return null
        const lengthEnd = line.indexOf(",", topicEnd + 2)
        if (lengthEnd < 0) return null
        const length = parseInt(line.substr(topicEnd + 2, lengthEnd - topicEnd - 2))
        if (isNaN(length)) return null

        let message = line.substr(lengthEnd + 1)
        if (message.length > 0 && message.charAt(message.length - 1) == "\r") {
            message = message.substr(0, message.length - 1)
        }
        // Only comparable for ASCII: the serial driver may split multi-byte characters.
        if (utf8Length(message) == message.length && message.length < length) return null
        return { topic: line.substr(topicStart + 2, topicEnd - topicStart - 2), message: message }
    }

    /**
     * Build the publish command. Returns null if it is too long for the module.
     */
    export function buildPublish(topic: string, msg: string, qos: number, retain: boolean): string {
        const command = `AT+MQTTPUB=0,"${escapeAt(topic)}","${escapeAt(msg)}",${qos},${retain ? 1 : 0}`
        return utf8Length(command) > MAX_COMMAND_BYTES ? null : command
    }

    export function buildConnect(host: string, port: number, reconnect: boolean): string {
        return `AT+MQTTCONN=0,"${host}",${port},${reconnect ? 1 : 0}`
    }
}
