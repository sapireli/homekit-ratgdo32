/***********************************************************************
 * homekit-ratgdo logger web page javascript functions
 *
 * Copyright (c) 2024-25 David Kerr, https://github.com/dkerr64
 *
 */

// Global vars...
var evtSource = undefined;      // for Server Sent Events (SSE)
var serverStatus = undefined;   // for status
const clientUUID = uuidv4();    // uniquely identify this session
var logReconnectTimer = undefined;
var logConnectionGeneration = 0;
var sysLogLoaded = false;
var tmpLogMsgs = [];

function msToTime(duration) {
    let seconds = Math.floor((duration / 1000) % 60),
        minutes = Math.floor((duration / (1000 * 60)) % 60),
        hours = Math.floor((duration / (1000 * 60 * 60)) % 24),
        days = Math.floor((duration / (1000 * 60 * 60 * 24)));

    hours = (hours < 10) ? "0" + hours : hours;
    minutes = (minutes < 10) ? "0" + minutes : minutes;
    seconds = (seconds < 10) ? "0" + seconds : seconds;

    return days + " days " + hours + " hrs " + minutes + " mins " + seconds + " secs";
}

function openTab(evt, tabName) {
    var i, tabcontent, tablinks;
    // Get all elements with class="tabcontent" and hide them
    tabcontent = document.getElementsByClassName("tabcontent");
    for (i = 0; i < tabcontent.length; i++) {
        tabcontent[i].style.display = "none";
    }
    document.getElementById("clearLogBtn").style.display = "none";
    document.getElementById("reloadLogButton").style.display = "none";
    document.getElementById("clearBtn").style.display = "none";
    // Get all elements with class="tablinks" and remove the class "active"
    tablinks = document.getElementsByClassName("tablinks");
    for (i = 0; i < tablinks.length; i++) {
        tablinks[i].className = tablinks[i].className.replace(" active", "");
    }
    // Show the current tab, and add an "active" class to the button that opened the tab
    document.getElementById(tabName).style.display = "block";
    evt.currentTarget.className += " active";
    if (tabName === "logTab") {
        document.getElementById("clearLogBtn").style.display = "inline-block";
        document.getElementById("reloadLogButton").style.display = "inline-block";
    } else if (tabName === "crashTab") {
        if (serverStatus?.crashCount != 0) {
            document.getElementById("clearBtn").style.display = "inline-block";
        }
    } else if (tabName === "statusTab") {
        // Refresh status from the server
        loaderElem.style.visibility = "visible";
        document.getElementById("statusjson").innerText = "";
        fetch("status.json", { method: "GET", headers: apiHeaders() })
            .then((response) => {
                if (!response.ok || response.status !== 200) {
                    throw new Error(`Error requesting status.json, RC: ${response.status}`);
                } else {
                    return response.text();
                }
            })
            .then((text) => {
                serverStatus = JSON.parse(text);
                document.getElementById("statusjson").innerText = text;
            })
            .catch(error => console.warn(error))
            .finally(() => { loaderElem.style.visibility = "hidden"; });
    }
}

async function loadLogs() {
    const generation = ++logConnectionGeneration;
    clearTimeout(logReconnectTimer);
    if (evtSource) evtSource.close();
    sysLogLoaded = false;
    tmpLogMsgs.length = 0;
    // Load all the logs in parallel, showing progress indicator while we do...
    loaderElem.style.visibility = "visible";
    try {
        // Status supplies the username and whether authentication is required.
        const response = await fetch("status.json", { method: "GET", headers: apiHeaders() });
        if (!response.ok || response.status !== 200) {
            throw new Error(`Error requesting status.json, RC: ${response.status}`);
        }
        const status = JSON.parse(await response.text());
        if (generation !== logConnectionGeneration) return;
        serverStatus = status;
        const authenticated = await checkAuth(false);
        if (generation !== logConnectionGeneration) return;
        if (!authenticated) {
            loaderElem.style.visibility = "hidden";
            console.warn("Authentication failed in loadLogs");
            return false;
        }
        console.log("Authentication successful in loadLogs");
        subscribeLogs(generation);
        // Saved logs must remain available when the live stream cannot open.
        loadLogPages(generation);
    } catch (error) {
        console.warn(error);
        if (generation === logConnectionGeneration) loaderElem.style.visibility = "hidden";
        return false;
    }
}

function subscribeLogs(generation) {
    if (generation !== logConnectionGeneration) return;
    const retry = () => {
        if (generation !== logConnectionGeneration) return;
        clearTimeout(logReconnectTimer);
        logReconnectTimer = setTimeout(() => subscribeLogs(generation), 5000);
    };
    console.log("Subscribe to Server Sent Events");
    fetch("rest/events/subscribe?id=" + clientUUID + "&log=1&heartbeat=0", { method: "GET", headers: apiHeaders() })
        .then((response) => {
            if (!response.ok || response.status !== 200) {
                throw new Error(`Error registering for Server Sent Events, RC: ${response.status}`);
            } else {
                return response.text();
            }
        })
        .then((text) => {
            if (generation !== logConnectionGeneration) return;
            const evtUrl = text + '?id=' + clientUUID;
            console.log(`Register for Server Sent Events at ${evtUrl}`);
            const source = evtSource = new EventSource(evtUrl);
            source.addEventListener("logger", (event) => {
                if (generation !== logConnectionGeneration || source !== evtSource) return;
                let divElem = document.getElementById("logTab");
                let scroll = (divElem.scrollHeight - divElem.scrollTop - divElem.clientHeight) < 10;
                document.getElementById("showlog").insertAdjacentText('beforeend', event.data + "\n");
                if (!sysLogLoaded) tmpLogMsgs.push(event.data);
                // Only scroll the page if we are already at bottom of the page
                if (scroll) divElem.scrollTop = divElem.scrollHeight;
            });
            source.addEventListener("error", (event) => {
                if (generation !== logConnectionGeneration || source !== evtSource) return;
                // Re-register because the server may have reclaimed the old slot.
                console.log(`SSE error occurred while attempting to connect to ${source.url}`);
                source.close();
                retry();
            });
        })
        .catch((error) => {
            console.warn(`Failed to register for Server Sent Events: ${error}`);
            retry();
        });
}

async function loadLogPages(generation) {
    // Load the pages in background
    return Promise.allSettled([

        fetch("showlog", { method: "GET", headers: apiHeaders() })
            .then((response) => {
                if (!response.ok || response.status !== 200) {
                    throw new Error(`Error requesting logs, RC: ${response.status}`);
                } else {
                    return response.text();
                }
            })
            .then((text) => {
                if (generation !== logConnectionGeneration) return;
                // reduce newlines down to single \n
                text = text.replaceAll('\r\n', '\n');
                for (const line of tmpLogMsgs) {
                    console.log(`Remove dup: ${line}`);
                    text = text.replace(line + '\n', '');
                }
                tmpLogMsgs.length = 0;
                sysLogLoaded = true;
                document.getElementById("showlog").insertAdjacentText('afterbegin', text);
                let divElem = document.getElementById("logTab");
                // Scroll to the bottom
                divElem.scrollTop = divElem.scrollHeight;
            })
            .catch(error => {
                console.warn(error);
                if (generation === logConnectionGeneration) {
                    // No history will arrive to reconcile with live messages.
                    tmpLogMsgs.length = 0;
                    sysLogLoaded = true;
                }
            }),

        fetch("status.json", { method: "GET", headers: apiHeaders() })
            .then((response) => {
                if (!response.ok || response.status !== 200) {
                    throw new Error(`Error requesting status.json, RC: ${response.status}`);
                } else {
                    return response.text();
                }
            })
            .then((text) => {
                if (generation !== logConnectionGeneration) return;
                serverStatus = JSON.parse(text);
                document.getElementById("deviceName").textContent = serverStatus.deviceName;
                document.title = serverStatus.deviceName;
                document.getElementById("statusjson").innerText = text;
            })
            .catch(error => console.warn(error)),

        fetch("showrebootlog", { method: "GET", headers: apiHeaders() })
            .then((response) => {
                if (!response.ok || response.status !== 200) {
                    throw new Error(`Error requesting reboot logs, RC: ${response.status}`);
                } else {
                    return response.text();
                }
            })
            .then((text) => {
                if (generation !== logConnectionGeneration) return;
                document.getElementById("rebootlog").innerText = text;
            })
            .catch(error => console.warn(error)),

        fetch("crashlog", { method: "GET", headers: apiHeaders() })
            .then((response) => {
                if (!response.ok || response.status !== 200) {
                    throw new Error(`Error requesting crash logs, RC: ${response.status}`);
                } else {
                    return response.text();
                }
            })
            .then((text) => {
                if (generation !== logConnectionGeneration) return;
                document.getElementById("crashlog").innerText = text;
            })
            .catch(error => console.warn(error)),
    ])
        .then((results) => {
            if (generation !== logConnectionGeneration) return;
            // Once all loaded reset the progress indicator
            loaderElem.style.visibility = "hidden";
            console.log("All logs loaded");
            //console.log(results);
        });
}

async function clearLog(reload) {
    // Erase current content
    document.getElementById("showlog").innerText = "";
    document.getElementById("showLogHeader").innerHTML = "";
    // Load logs
    if (reload) loadLogs();
}

async function clearCrashLog() {
    loaderElem.style.visibility = "visible";
    const response = await fetch('clearcrashlog', { method: "GET", headers: apiHeaders() });
    if (!response.ok) {
        loaderElem.style.visibility = "hidden";
        console.warn("Unable to clear the crash log", response.status);
        return;
    }
    document.getElementById("clearBtn").style.display = "none";
    if (serverStatus) serverStatus.crashCount = 0;
    document.getElementById("crashlog").innerText = "No crashes saved";
    loaderElem.style.visibility = "hidden";
}
// Generate a UUID.  Cannot use crypto.randomUUID() because that will only run
// in a secure environment, which is not possible with ratgdo.
function uuidv4() {
    return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, c =>
        (+c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> +c / 4).toString(16)
    );
}
