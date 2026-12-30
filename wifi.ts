//% color=#4ca630 icon="\uf1eb" 
//% block="PlanetX_IoT" blockId="PlanetX_IoT"
namespace PlanetX_IOT {

    export enum DigitalRJPin {
        //% block="J1"
        J1,
        //% block="J2"
        J2,
        //% block="J3"
        J3,
        //% block="J4"
        J4
    }

    type MsgHandler = {
        [key: string]: {
            [key: string]: any
        }
    }

    let wifi_connected = false;
    const msgHandlerMap: MsgHandler = {};

    /*
    * on serial received data
    */
    let strBuf = ""
    function serialDataHandler() {
        const str = strBuf + serial.readString();
        let splits = str.split("\n")
        if (str.charCodeAt(str.length - 1) != 10) {
            strBuf = splits.pop()
        } else {
            strBuf = ""
        }
        for (let i = 0; i < splits.length; i++) {
            let res = splits[i]
            if (res.includes("+MQTTSUBRECV:")) {
                // Only for the MQTT handler: the text may contain any other key.
                const recv = msgHandlerMap["MQTTSUBRECV"]
                if (recv && recv.type == 0) recv.handler(res)
                continue
            }
            const line = res.trim()
            if (line == "OK") {
                commandResult = 1
            } else if (line == "ERROR" || line == "FAIL") {
                commandResult = 2
            }
            Object.keys(msgHandlerMap).forEach(key => {
                if (res.includes(key)) {
                    if (msgHandlerMap[key].type == 0) {
                        msgHandlerMap[key].handler(res)
                    } else {
                        msgHandlerMap[key].msg = res;
                    }
                }
            })
        }
    }

    // Commands run one after another in the order they were called, otherwise answers get mixed up.
    let commandNext = 0
    let commandCurrent = 0
    let commandResult = 0 // 0: waiting, 1: OK, 2: ERROR or FAIL

    function lockCommand() {
        const ticket = commandNext++
        while (commandCurrent != ticket) basic.pause(5)
    }

    function unlockCommand() {
        commandCurrent++
    }

    /**
     * Send an AT command and wait until the module answers. Returns true for OK.
     * Do not call it directly inside a registerMsgHandler handler, it would block the answer.
     */
    export function sendCommand(command: string, timeout: number = 1000): boolean {
        lockCommand()
        commandResult = 0
        serial.writeString(`${command}\u000D\u000A`)
        const end = input.runningTime() + timeout
        while (commandResult == 0 && input.runningTime() < end) basic.pause(5)
        const ok = commandResult == 1
        unlockCommand()
        return ok
    }

    // write AT command with CR+LF ending
    export function sendAT(command: string, wait: number = 0) {
        lockCommand()
        serial.writeString(`${command}\u000D\u000A`)
        basic.pause(wait)
        unlockCommand()
    }

    export function registerMsgHandler(key: string, handler: (res: string) => void) {
        msgHandlerMap[key] = {
            type: 0,
            handler
        }
    }

    export function removeMsgHandler(key: string) {
        delete msgHandlerMap[key]
    }

    export function waitForResponse(key: string, wait: number = 1000): string {
        let timeout = input.runningTime() + wait;
        msgHandlerMap[key] = {
            type: 1,
        }
        while (timeout > input.runningTime()) {
            if (msgHandlerMap[key] == null || msgHandlerMap[key] == undefined) {
                return null;
            } else if (msgHandlerMap[key].msg) {
                let res = msgHandlerMap[key].msg
                delete msgHandlerMap[key]
                return res
            }
            basic.pause(5);
        }
        delete msgHandlerMap[key]
        return null;
    }

    export function sendRequest(command: string, key: string, wait: number = 1000): string {
        lockCommand()
        serial.writeString(`${command}\u000D\u000A`)
        const res = waitForResponse(key, wait)
        unlockCommand()
        return res
    }

    export function resetEsp8266() {
        sendRequest("AT+RST", "ready", 3000)
        sendCommand("ATE0") // no echo
        // Otherwise the module joins the last network by itself after a reset. That collides
        // with connectWifi and often leaves it without an IP address.
        sendCommand("AT+CWAUTOCONN=0")
        // set to STA mode
        if (!sendCommand("AT+CWMODE=1")) {
            sendCommand("AT+CWMODE=1")
        }
    }

    /**
     * Initialize ESP8266 module
     * @param Rjpin Port connected to the module.
     * @param baudrate Baud rate argument; the current implementation always uses 115200 baud.
     */
    //% block="set wifi module %Rjpin Baud rate %baudrate"
    //% ssid.defl=your_ssid
    //% pw.defl=your_password weight=100
    //% color=#EA5532
    export function initWIFI(Rjpin: DigitalRJPin, baudrate: BaudRate) {
        let pin_tx = SerialPin.P1
        let pin_rx = SerialPin.P8
        switch (Rjpin) {
            case DigitalRJPin.J1:
                pin_tx = SerialPin.P8
                pin_rx = SerialPin.P1
                break;
            case DigitalRJPin.J2:
                pin_tx = SerialPin.P12
                pin_rx = SerialPin.P2
                break;
            case DigitalRJPin.J3:
                pin_tx = SerialPin.P14
                pin_rx = SerialPin.P13
                break;
            case DigitalRJPin.J4:
                pin_tx = SerialPin.P16
                pin_rx = SerialPin.P15
                break;
        }
        serial.redirect(pin_tx, pin_rx, BaudRate.BaudRate115200)
        serial.setTxBufferSize(250)
        serial.setRxBufferSize(250)
        serial.onDataReceived(serial.delimiters(Delimiters.NewLine), serialDataHandler)
        resetEsp8266()
    }

    /**
     * connect to Wifi router
     * @param ssid Wi-Fi network name (SSID).
     * @param pw Wi-Fi network password.
     */
    //% block="connect Wifi SSID = %ssid|KEY = %pw"
    //% ssid.defl=your_ssid
    //% pw.defl=your_pwd weight=95
    //% color=#EA5532
    export function connectWifi(ssid: string, pw: string) {
        registerMsgHandler("WIFI DISCONNECT", () => wifi_connected = false)
        registerMsgHandler("WIFI GOT IP", () => wifi_connected = true)
        let retryCount = 3;
        while (true) {
            // connect to Wifi router, this takes about 5 s
            if (sendCommand(`AT+CWJAP="${escapeAt(ssid)}","${escapeAt(pw)}"`, 15000)) {
                pauseUntil(() => wifi_connected, 3500)
            }
            if (wifi_connected == false && --retryCount > 0) {
                resetEsp8266()
            } else {
                break
            }
        };
    }

    /**
     * Warning: Deprecated.
     * Check if ESP8266 successfully connected to Wifi
     * @param state Connection state to check: true for connected, false for disconnected.
     */
    //% block="Wifi connected %State" weight=70
    //% color=#EA5532
    export function wifiState(state: boolean) {
        return wifi_connected === state
    }

}
/************************************************************************
 * MQTT
 ************************************************************************/
namespace PlanetX_IOT {

    export enum SchemeList {
        //% block="TCP"
        TCP = 1,
        //% block="TLS"
        TLS = 2
    }

    export enum QosList {
        //% block="0"
        Qos0 = 0,
        //% block="1"
        Qos1,
        //% block="2"
        Qos2
    }

    let mqtt_connected: boolean = false
    const mqtt_subHandlers: { [topic: string]: (message: string) => void } = {}
    const mqtt_subQos: { [topic: string]: number } = {}
    let mqtt_willTopic = ""
    let mqtt_willMessage = ""
    let mqtt_connectHandler: () => void = null

    function subscribe(topic: string) {
        sendCommand(`AT+MQTTSUB=0,"${escapeAt(topic)}",${mqtt_subQos[topic]}`, 3000)
    }

    // The module forgets its subscriptions whenever the connection drops.
    function onConnected() {
        mqtt_connected = true
        control.inBackground(() => {
            Object.keys(mqtt_subQos).forEach(topic => subscribe(topic))
            if (mqtt_connectHandler) mqtt_connectHandler()
        })
    }


    /*----------------------------------MQTT-----------------------*/
    /*
     * Set  MQTT client
     */
    //% subcategory=MQTT weight=30
    //% blockId=initMQTT block="Set MQTT client config|scheme: %scheme clientID: %clientID username: %username password: %password path: %path"
    //% color=#EA5532
    /**
     * Configure the MQTT client and connection security mode.
     * @param scheme MQTT transport: TCP or TLS.
     * @param clientID MQTT client identifier.
     * @param username Username for MQTT authentication.
     * @param password Password for MQTT authentication.
     * @param path MQTT connection path passed to the Wi-Fi module; use an empty string if not required.
     */
    export function setMQTT(scheme: SchemeList, clientID: string, username: string, password: string, path: string): void {
        sendCommand(`AT+MQTTUSERCFG=0,${scheme},"${escapeAt(clientID)}","${escapeAt(username)}","${escapeAt(password)}",0,0,"${escapeAt(path)}"`, 2000)
    }

    /**
     * Set the message the broker sends if this device disappears. Use it before connecting.
     * @param topic MQTT topic name.
     * @param message Message text, for example offline. The broker keeps it (retained).
     */
    //% subcategory=MQTT weight=28
    //% blockId=setMQTTLastWill block="set last will topic: %topic message: %message"
    //% topic.defl=topic/status message.defl=offline
    //% color=#EA5532
    export function setLastWill(topic: string, message: string): void {
        mqtt_willTopic = topic
        mqtt_willMessage = message
    }

    /**
     * Run code after every connection to the broker, also after an automatic reconnect.
     * @param handler Code to run when the connection is ready.
     */
    //% subcategory=MQTT weight=23
    //% blockId=onMQTTConnected block="when MQTT broker connected"
    //% color=#EA5532
    export function onMqttConnected(handler: () => void): void {
        mqtt_connectHandler = handler
    }

    /*
     * Connect to MQTT broker
     */
    //% subcategory=MQTT weight=25
    //% blockId=connectMQTT block="connect MQTT broker host: %host port: %port reconnect: $reconnect"
    //% color=#EA5532
    /**
     * Connect to the MQTT broker.
     * @param host MQTT broker hostname or IP address.
     * @param port MQTT broker port number.
     * @param reconnect true: the module reconnects by itself after a lost connection.
     */
    export function connectMQTT(host: string, port: number, reconnect: boolean): void {
        registerMsgHandler("+MQTTDISCONNECTED", () => mqtt_connected = false)
        registerMsgHandler("+MQTTCONNECTED", onConnected)
        registerMsgHandler("MQTTSUBRECV", (res) => {
            const received = parseSubRecv(res)
            if (!received) return
            const handler = mqtt_subHandlers[received.topic]
            // In the background, so that the handler can send commands itself.
            if (handler) control.inBackground(() => handler(received.message))
        })
        if (mqtt_willTopic) {
            sendCommand(`AT+MQTTCONNCFG=0,60,0,"${escapeAt(mqtt_willTopic)}","${escapeAt(mqtt_willMessage)}",0,1`, 2000)
        }
        let retryCount = 3
        do {
            if (sendCommand(buildConnect(host, port, reconnect), 10000)) {
                pauseUntil(() => mqtt_connected, 3500)
            }
        } while (mqtt_connected == false && --retryCount > 0);
    }

    /*
     * Check if ESP8266 successfully connected to mqtt broker
     */
    //% block="MQTT broker is connected"
    //% subcategory="MQTT" weight=24
    //% color=#EA5532
    /**
     * Check whether the MQTT broker is connected.
     */
    export function isMqttBrokerConnected() {
        return mqtt_connected
    }

    /*
     * send message
     */
    //% subcategory=MQTT weight=21
    //% blockId=sendMQTT block="publish %msg to Topic:%topic with Qos:%qos"
    //% msg.defl=hello
    //% topic.defl=topic/1
    //% color=#EA5532
    /**
     * Publish a message to the selected MQTT topic with the selected QoS.
     * @param msg Message text to publish.
     * @param topic MQTT topic name.
     * @param qos MQTT quality of service level: 0, 1 or 2.
     */
    export function publishMqttMessage(msg: string, topic: string, qos: QosList): void {
        publish(msg, topic, qos, false)
    }

    /**
     * Publish a message that the broker keeps for later subscribers. Returns true if the module accepted it.
     * @param msg Message text to publish.
     * @param topic MQTT topic name.
     * @param qos MQTT quality of service level: 0, 1 or 2.
     */
    //% subcategory=MQTT weight=20
    //% blockId=sendMQTTRetained block="publish retained %msg to Topic:%topic with Qos:%qos"
    //% msg.defl=online topic.defl=topic/status
    //% color=#EA5532
    export function publishRetained(msg: string, topic: string, qos: QosList): boolean {
        return publish(msg, topic, qos, true)
    }

    function publish(msg: string, topic: string, qos: number, retain: boolean): boolean {
        const command = buildPublish(topic, msg, qos, retain)
        return command != null && sendCommand(command, 3000)
    }

    /*
     * disconnect MQTT broker
     */
    //% subcategory=MQTT weight=15
    //% blockId=breakMQTT block="Disconnect from broker"
    //% color=#EA5532
    /**
     * Disconnect from the MQTT broker.
     */
    export function breakMQTT(): void {
        removeMsgHandler("MQTTSUBRECV")
        removeMsgHandler("+MQTTDISCONNECTED")
        removeMsgHandler("+MQTTCONNECTED")
        sendCommand("AT+MQTTCLEAN=0", 2000)
        mqtt_connected = false
    }

    //% block="when Topic: %topic have new $message with Qos: %qos"
    //% subcategory=MQTT weight=10
    //% draggableParameters
    //% topic.defl=topic/1
    //% color=#EA5532
    /**
     * Run the handler when a message arrives on the subscribed MQTT topic.
     * @param topic MQTT topic name.
     * @param qos MQTT quality of service level: 0, 1 or 2.
     * @param handler Code to run with the received message text.
     */
    export function MqttEvent(topic: string, qos: QosList, handler: (message: string) => void) {
        mqtt_subHandlers[topic] = handler
        mqtt_subQos[topic] = qos
        if (mqtt_connected) subscribe(topic)
    }

}

/************************************************************************
 * thingspeak
 ************************************************************************/
namespace PlanetX_IOT {

    const THINGSPEAK_HOST = "api.thingspeak.com"
    const THINGSPEAK_PORT = 80

    let thingspeak_connected: boolean = false
    let thingSpeakDatatemp = ""

    /**
     * Connect to ThingSpeak
     */
    //% block="connect thingspeak"
    //% write_api_key.defl=your_write_api_key
    //% subcategory="ThingSpeak" weight=90
    //% color=#EA5532
    export function connectThingSpeak() {
        thingspeak_connected = true
    }

    /**
     * Connect to ThingSpeak and set data.
     * @param write_api_key ThingSpeak channel Write API Key.
     * @param n1 Numeric value for upload field 1.
     * @param n2 Numeric value for upload field 2.
     * @param n3 Numeric value for upload field 3.
     * @param n4 Numeric value for upload field 4.
     * @param n5 Numeric value for upload field 5.
     * @param n6 Numeric value for upload field 6.
     * @param n7 Numeric value for upload field 7.
     * @param n8 Numeric value for upload field 8.
     */
    //% block="set data to send ThingSpeak | Write API key = %write_api_key|Field 1 = %n1||Field 2 = %n2|Field 3 = %n3|Field 4 = %n4|Field 5 = %n5|Field 6 = %n6|Field 7 = %n7|Field 8 = %n8"
    //% write_api_key.defl=your_write_api_key
    //% expandableArgumentMode="enabled"
    //% subcategory="ThingSpeak" weight=85
    //% color=#EA5532
    export function setData(write_api_key: string, n1: number = 0, n2: number = 0, n3: number = 0, n4: number = 0, n5: number = 0, n6: number = 0, n7: number = 0, n8: number = 0) {
        thingSpeakDatatemp = "AT+HTTPCLIENT=2,0,\"http://api.thingspeak.com/update?api_key="
            + write_api_key
            + "&field1="
            + n1
            + "&field2="
            + n2
            + "&field3="
            + n3
            + "&field4="
            + n4
            + "&field5="
            + n5
            + "&field6="
            + n6
            + "&field7="
            + n7
            + "&field8="
            + n8
            + "\",,,1"
    }

    /**
     * upload data. It would not upload anything if it failed to connect to Wifi or ThingSpeak.
     */
    //% block="Upload data to ThingSpeak"
    //% subcategory="ThingSpeak" weight=80
    //% color=#EA5532
    export function uploadData() {
        sendRequest(thingSpeakDatatemp, "http", 2000)
        basic.pause(200)
    }

    /*
     * Check if ESP8266 successfully connected to ThingSpeak
     */
    //% block="ThingSpeak connected %State"
    //% subcategory="ThingSpeak" weight=65
    //% color=#EA5532
    /**
     * Check whether the ThingSpeak connection matches the selected state.
     * @param state Connection state to check: true for connected, false for disconnected.
     */
    export function thingSpeakState(state: boolean) {
        return thingspeak_connected === state
    }

}


/************************************************************************
 * smart_iot
 ************************************************************************/
namespace PlanetX_IOT {

    export enum SmartIotSwitchState {
        //% block="on"
        on = 1,
        //% block="off"
        off = 2
    }

    let smartiot_connected: boolean = false
    let smartiot_sendMsg: string = ""
    let smartiot_lastSendTime: number = 0
    let smartiot_switchListenFlag: boolean = false
    let smartiot_switchStatus: boolean = false
    let smartiot_host: string = "http://www.smartiot.space"
    let smartiot_port: number = 8080
    let smartiot_token: string = ""
    let smartiot_topic: string = ""

    export function setSmartIotAddr(host: any, port: any) {
        smartiot_host = host
        smartiot_port = port
    }

    function concatReqMsg(queryString: string): string {
        return `AT+HTTPCLIENT=2,0,\"${smartiot_host}:${smartiot_port}${queryString}\",,,1`;
    }

    /* ----------------------------------- smartiot ----------------------------------- */
    /*
     * Connect to smartiot
     */
    //% subcategory=SmartIoT weight=50
    //% blockId=initsmartiot block="Connect SmartIoT with userToken: %userToken topic: %topic"
    //% color=#EA5532
    /**
     * Connect to the SmartIoT platform.
     * @param userToken SmartIoT user token.
     * @param topic SmartIoT topic name.
     */
    export function connectSmartiot(userToken: string, topic: string): void {
        smartiot_token = userToken
        smartiot_topic = topic
        for (let i = 0; i < 3; i++) {
            let ret = sendRequest(concatReqMsg(`/iot/iotTopic/getTopicStatus/${userToken}/${topic}`), '"code":200', 2000);
            if (ret != null) {
                smartiot_connected = true
                if (ret.includes('switchOn')) {
                    smartiot_switchStatus = true
                    return
                }
            }
            smartiot_connected = (ret != null)
        }
    }

    /**
     * save the data to be sent to SmartIoT
     * @param n1 Numeric value for upload field 1.
     * @param n2 Numeric value for upload field 2.
     * @param n3 Numeric value for upload field 3.
     * @param n4 Numeric value for upload field 4.
     * @param n5 Numeric value for upload field 5.
     * @param n6 Numeric value for upload field 6.
     * @param n7 Numeric value for upload field 7.
     * @param n8 Numeric value for upload field 8.
     */
    //% subcategory=SmartIoT weight=48
    //% blockId=setSmartIotUploadData block="set data to send SmartIoT |Data 1 = %n1||Data 2 = %n2|Data 3 = %n3|Data 4 = %n4|Data 5 = %n5|Data 6 = %n6|Data 7 = %n7|Data 8 = %n8"
    //% color=#EA5532
    export function setSmartIotUploadData(
        n1: number = 0,
        n2: number = 0,
        n3: number = 0,
        n4: number = 0,
        n5: number = 0,
        n6: number = 0,
        n7: number = 0,
        n8: number = 0
    ): void {
        smartiot_sendMsg = concatReqMsg(
            `/iot/iotTopicData/addTopicData?userToken=${smartiot_token}&topicName=${smartiot_topic}`
            + "&data1=" + n1
            + "&data2=" + n2
            + "&data3=" + n3
            + "&data4=" + n4
            + "&data5=" + n5
            + "&data6=" + n6
            + "&data7=" + n7
            + "&data8=" + n8
        )
    }

    /**
     * upload data to smartiot
     */
    //% subcategory=SmartIoT weight=45
    //% blockId=uploadSmartIotData block="Upload data %data to SmartIoT"
    //% color=#EA5532
    export function uploadSmartIotData(): void {
        if (!connectSmartiot) {
            return
        }
        basic.pause(smartiot_lastSendTime + 1000 - input.runningTime())
        sendAT(smartiot_sendMsg)
        smartiot_lastSendTime = input.runningTime();
    }

    /*
     * Check if ESP8266 successfully connected to SmartIot
     */
    //% block="SmartIoT connection %State"
    //% subcategory=SmartIoT weight=35
    //% color=#EA5532
    /**
     * Check whether the SmartIoT connection matches the selected state.
     * @param state Connection state to check: true for connected, false for disconnected.
     */
    export function smartiotState(state: boolean) {
        return smartiot_connected == state;
    }

    //% block="When SmartIoT switch %vocabulary"
    //% subcategory=SmartIoT weight=30
    //% state.fieldEditor="gridpicker" state.fieldOptions.columns=2
    //% color=#EA5532
    /**
     * Run the handler when the SmartIoT switch changes to the selected state.
     * @param state Switch state that triggers the handler: on or off.
     * @param handler Code to run when the event occurs.
     */
    export function iotSwitchEvent(state: SmartIotSwitchState, handler: () => void) {
        if (state == SmartIotSwitchState.on) {
            registerMsgHandler('{"code":200,"msg":null,"data":"switchOn"}', () => {
                if (smartiot_connected && !smartiot_switchStatus) {
                    handler();
                }
                smartiot_switchStatus = true;
            })
        } else {
            registerMsgHandler('{"code":200,"msg":null,"data":"switchOff"}', () => {
                if (smartiot_connected && smartiot_switchStatus) {
                    handler();
                }
                smartiot_switchStatus = false;
            })
        }

        if (!smartiot_switchListenFlag) {
            basic.forever(() => {
                if (smartiot_connected) {
                    sendAT(concatReqMsg(`/iot/iotTopic/getTopicStatus/${smartiot_token}/${smartiot_topic}`));
                }
                basic.pause(1000)
            })
            smartiot_switchListenFlag = true
        }
    }

}

/************************************************************************
 * IFTTT
 ************************************************************************/
namespace PlanetX_IOT {


    let iftttkey_def = ""
    let iftttevent_def = ""

    /*
     * set ifttt
     */
    //% subcategory=IFTTT weight=9
    //% blockId=setIFTTT block="set IFTTT key:%key event:%event"
    //% color=#EA5532
    /**
     * Set the IFTTT key and event name.
     * @param key IFTTT Webhooks key.
     * @param event IFTTT Webhooks event name.
     */
    export function setIFTTT(key: string, event: string): void {
        iftttkey_def = key
        iftttevent_def = event
    }

    /*
     * post ifttt
     */
    //% subcategory=IFTTT weight=8
    //% blockId=postIFTTT block="post IFTTT with|value1:%value value2:%value2 value3:%value3"
    //% color=#EA5532
    /**
     * Send three values to the configured IFTTT event.
     * @param value1 Text sent as value1 to the IFTTT event.
     * @param value2 Text sent as value2 to the IFTTT event.
     * @param value3 Text sent as value3 to the IFTTT event.
     */
    export function postIFTTT(value1: string, value2: string, value3: string): void {
        let sendST1 = "AT+HTTPCLIENT=3,1,\"http://maker.ifttt.com/trigger/" + iftttevent_def + "/with/key/" + iftttkey_def + "\",,,2,"
        let sendST2 = "\"{\\\"value1\\\":\\\"" + value1 + "\\\"\\\,\\\"value2\\\":\\\"" + value2 + "\\\"\\\,\\\"value3\\\":\\\"" + value3 + "\\\"}\""
        let sendST = sendST1 + sendST2
        sendAT(sendST, 1000)
    }
}
