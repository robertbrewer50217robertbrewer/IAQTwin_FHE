// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { FHE, euint32, ebool } from "@fhevm/solidity/lib/FHE.sol";
import { SepoliaConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract IAQTwin_FHE is SepoliaConfig {
    struct EncryptedSensorData {
        uint256 sensorId;
        euint32 encryptedCO2;         // Encrypted CO2 level
        euint32 encryptedPM25;       // Encrypted PM2.5 level
        euint32 encryptedVOC;        // Encrypted VOC level
        euint32 encryptedHumidity;    // Encrypted humidity
        uint256 timestamp;
    }
    
    struct DecryptedSensorData {
        uint256 co2Level;
        uint256 pm25Level;
        uint256 vocLevel;
        uint256 humidity;
        bool isRevealed;
    }

    uint256 public sensorDataCount;
    mapping(uint256 => EncryptedSensorData) public encryptedSensorReadings;
    mapping(uint256 => DecryptedSensorData) public decryptedSensorReadings;
    
    mapping(string => euint32) private encryptedRoomStats;
    string[] private roomList;
    
    mapping(uint256 => uint256) private requestToSensorDataId;
    
    event SensorDataSubmitted(uint256 indexed id, uint256 timestamp);
    event DecryptionRequested(uint256 indexed id);
    event SensorDataDecrypted(uint256 indexed id);
    event VentilationOptimized(uint256 indexed roomId, uint256 fanSpeed);
    
    modifier onlyAuthorizedDevice(uint256 sensorId) {
        _;
    }
    
    function submitEncryptedSensorData(
        euint32 encryptedCO2,
        euint32 encryptedPM25,
        euint32 encryptedVOC,
        euint32 encryptedHumidity,
        string memory roomId
    ) public {
        sensorDataCount += 1;
        uint256 newId = sensorDataCount;
        
        encryptedSensorReadings[newId] = EncryptedSensorData({
            sensorId: newId,
            encryptedCO2: encryptedCO2,
            encryptedPM25: encryptedPM25,
            encryptedVOC: encryptedVOC,
            encryptedHumidity: encryptedHumidity,
            timestamp: block.timestamp
        });
        
        decryptedSensorReadings[newId] = DecryptedSensorData({
            co2Level: 0,
            pm25Level: 0,
            vocLevel: 0,
            humidity: 0,
            isRevealed: false
        });
        
        if (!FHE.isInitialized(encryptedRoomStats[roomId])) {
            encryptedRoomStats[roomId] = FHE.asEuint32(0);
            roomList.push(roomId);
        }
        
        emit SensorDataSubmitted(newId, block.timestamp);
    }
    
    function requestSensorDataDecryption(uint256 sensorDataId) public onlyAuthorizedDevice(sensorDataId) {
        EncryptedSensorData storage data = encryptedSensorReadings[sensorDataId];
        require(!decryptedSensorReadings[sensorDataId].isRevealed, "Already decrypted");
        
        bytes32[] memory ciphertexts = new bytes32[](4);
        ciphertexts[0] = FHE.toBytes32(data.encryptedCO2);
        ciphertexts[1] = FHE.toBytes32(data.encryptedPM25);
        ciphertexts[2] = FHE.toBytes32(data.encryptedVOC);
        ciphertexts[3] = FHE.toBytes32(data.encryptedHumidity);
        
        uint256 reqId = FHE.requestDecryption(ciphertexts, this.decryptSensorData.selector);
        requestToSensorDataId[reqId] = sensorDataId;
        
        emit DecryptionRequested(sensorDataId);
    }
    
    function decryptSensorData(
        uint256 requestId,
        bytes memory cleartexts,
        bytes memory proof
    ) public {
        uint256 sensorDataId = requestToSensorDataId[requestId];
        require(sensorDataId != 0, "Invalid request");
        
        EncryptedSensorData storage eData = encryptedSensorReadings[sensorDataId];
        DecryptedSensorData storage dData = decryptedSensorReadings[sensorDataId];
        require(!dData.isRevealed, "Already decrypted");
        
        FHE.checkSignatures(requestId, cleartexts, proof);
        
        uint32[] memory results = abi.decode(cleartexts, (uint32[]));
        
        dData.co2Level = results[0];
        dData.pm25Level = results[1];
        dData.vocLevel = results[2];
        dData.humidity = results[3];
        dData.isRevealed = true;
        
        emit SensorDataDecrypted(sensorDataId);
    }
    
    function getDecryptedSensorData(uint256 sensorDataId) public view returns (
        uint256 co2Level,
        uint256 pm25Level,
        uint256 vocLevel,
        uint256 humidity,
        bool isRevealed
    ) {
        DecryptedSensorData storage d = decryptedSensorReadings[sensorDataId];
        return (d.co2Level, d.pm25Level, d.vocLevel, d.humidity, d.isRevealed);
    }
    
    function calculatePollutionSpread(euint32[] memory co2Readings, euint32[] memory pm25Readings) public pure returns (euint32) {
        require(co2Readings.length == pm25Readings.length, "Data length mismatch");
        
        euint32 co2Sum = FHE.asEuint32(0);
        euint32 pm25Sum = FHE.asEuint32(0);
        
        for (uint i = 0; i < co2Readings.length; i++) {
            co2Sum = FHE.add(co2Sum, co2Readings[i]);
            pm25Sum = FHE.add(pm25Sum, pm25Readings[i]);
        }
        
        euint32 co2Avg = FHE.div(co2Sum, FHE.asEuint32(uint32(co2Readings.length)));
        euint32 pm25Avg = FHE.div(pm25Sum, FHE.asEuint32(uint32(pm25Readings.length)));
        
        return FHE.add(co2Avg, pm25Avg);
    }
    
    function optimizeVentilation(string memory roomId, euint32 currentFanSpeed) public returns (euint32) {
        require(FHE.isInitialized(encryptedRoomStats[roomId]), "Room not found");
        
        euint32 optimizedSpeed = FHE.add(currentFanSpeed, FHE.asEuint32(10));
        emit VentilationOptimized(bytes32ToUint(keccak256(abi.encodePacked(roomId))), 0); // Placeholder
        
        return optimizedSpeed;
    }
    
    function bytes32ToUint(bytes32 b) private pure returns (uint256) {
        return uint256(b);
    }
    
    function getRoomFromHash(uint256 hash) private view returns (string memory) {
        for (uint i = 0; i < roomList.length; i++) {
            if (bytes32ToUint(keccak256(abi.encodePacked(roomList[i]))) == hash) {
                return roomList[i];
            }
        }
        revert("Room not found");
    }
    
    function checkHealthRisk(euint32 co2Level, euint32 pm25Level) public pure returns (ebool) {
        euint32 thresholdCO2 = FHE.asEuint32(1000);
        euint32 thresholdPM25 = FHE.asEuint32(35);
        
        ebool co2Risk = FHE.gt(co2Level, thresholdCO2);
        ebool pm25Risk = FHE.gt(pm25Level, thresholdPM25);
        
        return FHE.or(co2Risk, pm25Risk);
    }
}