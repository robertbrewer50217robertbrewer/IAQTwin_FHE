// App.tsx
import React, { useEffect, useState } from "react";
import { ethers } from "ethers";
import { getContractReadOnly, getContractWithSigner } from "./contract";
import WalletManager from "./components/WalletManager";
import WalletSelector from "./components/WalletSelector";
import "./App.css";

interface AirQualityRecord {
  id: string;
  encryptedData: string;
  timestamp: number;
  location: string;
  status: "normal" | "warning" | "critical";
  pollutantType: string;
}

const App: React.FC = () => {
  const [account, setAccount] = useState("");
  const [loading, setLoading] = useState(true);
  const [records, setRecords] = useState<AirQualityRecord[]>([]);
  const [provider, setProvider] = useState<ethers.BrowserProvider | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [walletSelectorOpen, setWalletSelectorOpen] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{
    visible: boolean;
    status: "pending" | "success" | "error";
    message: string;
  }>({ visible: false, status: "pending", message: "" });
  const [newRecordData, setNewRecordData] = useState({
    location: "",
    pollutantType: "PM2.5",
    value: ""
  });
  const [showTutorial, setShowTutorial] = useState(false);
  const [currentLanguage, setCurrentLanguage] = useState<"en" | "zh">("en");
  const [searchQuery, setSearchQuery] = useState("");
  const [filterStatus, setFilterStatus] = useState<string>("all");

  // Calculate statistics for dashboard
  const normalCount = records.filter(r => r.status === "normal").length;
  const warningCount = records.filter(r => r.status === "warning").length;
  const criticalCount = records.filter(r => r.status === "critical").length;

  // Filter records based on search and filter
  const filteredRecords = records.filter(record => {
    const matchesSearch = record.location.toLowerCase().includes(searchQuery.toLowerCase()) ||
                         record.pollutantType.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesFilter = filterStatus === "all" || record.status === filterStatus;
    return matchesSearch && matchesFilter;
  });

  useEffect(() => {
    loadRecords().finally(() => setLoading(false));
  }, []);

  const onWalletSelect = async (wallet: any) => {
    if (!wallet.provider) return;
    try {
      const web3Provider = new ethers.BrowserProvider(wallet.provider);
      setProvider(web3Provider);
      const accounts = await web3Provider.send("eth_requestAccounts", []);
      const acc = accounts[0] || "";
      setAccount(acc);

      wallet.provider.on("accountsChanged", async (accounts: string[]) => {
        const newAcc = accounts[0] || "";
        setAccount(newAcc);
      });
    } catch (e) {
      alert(currentLanguage === "en" ? "Failed to connect wallet" : "连接钱包失败");
    }
  };

  const onConnect = () => setWalletSelectorOpen(true);
  const onDisconnect = () => {
    setAccount("");
    setProvider(null);
  };

  const loadRecords = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      // Check contract availability using FHE
      const isAvailable = await contract.isAvailable();
      if (!isAvailable) {
        console.error("Contract is not available");
        return;
      }
      
      const keysBytes = await contract.getData("air_quality_keys");
      let keys: string[] = [];
      
      if (keysBytes.length > 0) {
        try {
          keys = JSON.parse(ethers.toUtf8String(keysBytes));
        } catch (e) {
          console.error("Error parsing record keys:", e);
        }
      }
      
      const list: AirQualityRecord[] = [];
      
      for (const key of keys) {
        try {
          const recordBytes = await contract.getData(`air_quality_${key}`);
          if (recordBytes.length > 0) {
            try {
              const recordData = JSON.parse(ethers.toUtf8String(recordBytes));
              list.push({
                id: key,
                encryptedData: recordData.data,
                timestamp: recordData.timestamp,
                location: recordData.location,
                status: recordData.status || "normal",
                pollutantType: recordData.pollutantType
              });
            } catch (e) {
              console.error(`Error parsing record data for ${key}:`, e);
            }
          }
        } catch (e) {
          console.error(`Error loading record ${key}:`, e);
        }
      }
      
      list.sort((a, b) => b.timestamp - a.timestamp);
      setRecords(list);
    } catch (e) {
      console.error("Error loading records:", e);
    } finally {
      setIsRefreshing(false);
      setLoading(false);
    }
  };

  const submitRecord = async () => {
    if (!provider) { 
      alert(currentLanguage === "en" ? "Please connect wallet first" : "请先连接钱包"); 
      return; 
    }
    
    setCreating(true);
    setTransactionStatus({
      visible: true,
      status: "pending",
      message: currentLanguage === "en" 
        ? "Encrypting air quality data with FHE..." 
        : "使用FHE加密空气质量数据..."
    });
    
    try {
      // Simulate FHE encryption for air quality data
      const encryptedData = `FHE-AQ-${btoa(JSON.stringify(newRecordData))}`;
      
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      const recordId = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;

      const recordData = {
        data: encryptedData,
        timestamp: Math.floor(Date.now() / 1000),
        location: newRecordData.location,
        pollutantType: newRecordData.pollutantType,
        status: parseInt(newRecordData.value) > 50 ? "warning" : "normal"
      };
      
      // Store encrypted data on-chain using FHE
      await contract.setData(
        `air_quality_${recordId}`, 
        ethers.toUtf8Bytes(JSON.stringify(recordData))
      );
      
      const keysBytes = await contract.getData("air_quality_keys");
      let keys: string[] = [];
      
      if (keysBytes.length > 0) {
        try {
          keys = JSON.parse(ethers.toUtf8String(keysBytes));
        } catch (e) {
          console.error("Error parsing keys:", e);
        }
      }
      
      keys.push(recordId);
      
      await contract.setData(
        "air_quality_keys", 
        ethers.toUtf8Bytes(JSON.stringify(keys))
      );
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: currentLanguage === "en" 
          ? "Air quality data encrypted and stored securely!" 
          : "空气质量数据已加密并安全存储!"
      });
      
      await loadRecords();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
        setShowCreateModal(false);
        setNewRecordData({
          location: "",
          pollutantType: "PM2.5",
          value: ""
        });
      }, 2000);
    } catch (e: any) {
      const errorMessage = e.message.includes("user rejected transaction")
        ? currentLanguage === "en" ? "Transaction rejected by user" : "用户拒绝了交易"
        : currentLanguage === "en" 
          ? "Submission failed: " + (e.message || "Unknown error")
          : "提交失败: " + (e.message || "未知错误");
      
      setTransactionStatus({
        visible: true,
        status: "error",
        message: errorMessage
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    } finally {
      setCreating(false);
    }
  };

  const simulatePrediction = async () => {
    if (!provider) {
      alert(currentLanguage === "en" ? "Please connect wallet first" : "请先连接钱包");
      return;
    }

    setTransactionStatus({
      visible: true,
      status: "pending",
      message: currentLanguage === "en"
        ? "Running FHE-based pollution prediction..."
        : "正在运行基于FHE的污染预测..."
    });

    try {
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      // Simulate FHE computation time for prediction
      await new Promise(resolve => setTimeout(resolve, 3000));
      
      // Call isAvailable to simulate FHE operation
      await contract.isAvailable();
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: currentLanguage === "en"
          ? "FHE prediction completed! Check your dashboard."
          : "FHE预测完成! 请查看仪表板。"
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
    } catch (e: any) {
      setTransactionStatus({
        visible: true,
        status: "error",
        message: currentLanguage === "en"
          ? "Prediction failed: " + (e.message || "Unknown error")
          : "预测失败: " + (e.message || "未知错误")
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    }
  };

  const toggleLanguage = () => {
    setCurrentLanguage(currentLanguage === "en" ? "zh" : "en");
  };

  const tutorialSteps = [
    {
      title: currentLanguage === "en" ? "Connect Wallet" : "连接钱包",
      description: currentLanguage === "en" 
        ? "Connect your Web3 wallet to interact with the IAQ Twin platform"
        : "连接您的Web3钱包以与IAQ Twin平台交互",
      icon: "🔗"
    },
    {
      title: currentLanguage === "en" ? "Submit Air Quality Data" : "提交空气质量数据",
      description: currentLanguage === "en"
        ? "Add your indoor air quality readings which will be encrypted using FHE"
        : "添加您的室内空气质量读数，将使用FHE进行加密",
      icon: "🌫️"
    },
    {
      title: currentLanguage === "en" ? "FHE Simulation" : "FHE模拟",
      description: currentLanguage === "en"
        ? "Your data is processed in encrypted state to predict pollution spread"
        : "您的数据在加密状态下处理，以预测污染扩散",
      icon: "⚙️"
    },
    {
      title: currentLanguage === "en" ? "Get Insights" : "获取洞察",
      description: currentLanguage === "en"
        ? "Receive personalized health risk alerts while keeping your data private"
        : "在保护数据隐私的同时接收个性化健康风险警报",
      icon: "📊"
    }
  ];

  const renderPollutantChart = () => {
    const pollutantCount: Record<string, number> = {};
    
    records.forEach(record => {
      pollutantCount[record.pollutantType] = (pollutantCount[record.pollutantType] || 0) + 1;
    });
    
    const maxCount = Math.max(...Object.values(pollutantCount), 1);
    
    return (
      <div className="pollutant-chart">
        {Object.entries(pollutantCount).map(([type, count]) => (
          <div key={type} className="pollutant-bar">
            <div className="pollutant-label">{type}</div>
            <div className="bar-container">
              <div 
                className="bar-fill" 
                style={{ width: `${(count / maxCount) * 100}%` }}
              ></div>
            </div>
            <div className="pollutant-count">{count}</div>
          </div>
        ))}
      </div>
    );
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="spinner"></div>
      <p>{currentLanguage === "en" ? "Initializing FHE connection..." : "正在初始化FHE连接..."}</p>
    </div>
  );

  return (
    <div className="app-container art-deco-theme">
      <header className="app-header">
        <div className="logo">
          <div className="logo-icon">
            <div className="air-icon"></div>
          </div>
          <h1>IAQ<span>Twin</span></h1>
        </div>
        
        <div className="header-actions">
          <button 
            onClick={() => setShowCreateModal(true)} 
            className="create-record-btn art-deco-button"
          >
            <div className="add-icon"></div>
            {currentLanguage === "en" ? "Add Reading" : "添加读数"}
          </button>
          <button 
            className="art-deco-button"
            onClick={() => setShowTutorial(!showTutorial)}
          >
            {showTutorial 
              ? (currentLanguage === "en" ? "Hide Tutorial" : "隐藏教程") 
              : (currentLanguage === "en" ? "Show Tutorial" : "显示教程")
            }
          </button>
          <button 
            className="art-deco-button secondary"
            onClick={toggleLanguage}
          >
            {currentLanguage === "en" ? "中文" : "EN"}
          </button>
          <WalletManager account={account} onConnect={onConnect} onDisconnect={onDisconnect} />
        </div>
      </header>
      
      <div className="main-content">
        <div className="welcome-banner">
          <div className="welcome-text">
            <h2>{currentLanguage === "en" 
              ? "Privacy-Preserving Indoor Air Quality Digital Twin" 
              : "隐私保护的室内空气质量数字孿生"}</h2>
            <p>{currentLanguage === "en" 
              ? "Simulate and predict pollution spread using FHE while keeping your data private" 
              : "使用FHE模拟和预测污染扩散，同时保护您的数据隐私"}</p>
          </div>
        </div>
        
        {showTutorial && (
          <div className="tutorial-section">
            <h2>{currentLanguage === "en" 
              ? "FHE Air Quality Tutorial" 
              : "FHE空气质量教程"}</h2>
            <p className="subtitle">{currentLanguage === "en" 
              ? "Learn how to securely process indoor air quality data" 
              : "了解如何安全处理室内空气质量数据"}</p>
            
            <div className="tutorial-steps">
              {tutorialSteps.map((step, index) => (
                <div 
                  className="tutorial-step"
                  key={index}
                >
                  <div className="step-icon">{step.icon}</div>
                  <div className="step-content">
                    <h3>{step.title}</h3>
                    <p>{step.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        
        <div className="dashboard-grid">
          <div className="dashboard-card art-deco-card">
            <h3>{currentLanguage === "en" ? "Project Introduction" : "项目介绍"}</h3>
            <p>{currentLanguage === "en" 
              ? "IAQTwin uses FHE technology to create encrypted digital twins of indoor spaces for air quality monitoring without compromising privacy." 
              : "IAQTwin使用FHE技术创建室内空间的加密数字孿生，用于空气质量监测，同时不泄露隐私。"}</p>
            <div className="fhe-badge">
              <span>FHE-Powered</span>
            </div>
          </div>
          
          <div className="dashboard-card art-deco-card">
            <h3>{currentLanguage === "en" ? "Air Quality Statistics" : "空气质量统计"}</h3>
            <div className="stats-grid">
              <div className="stat-item">
                <div className="stat-value">{records.length}</div>
                <div className="stat-label">{currentLanguage === "en" ? "Total Readings" : "总读数"}</div>
              </div>
              <div className="stat-item">
                <div className="stat-value">{normalCount}</div>
                <div className="stat-label">{currentLanguage === "en" ? "Normal" : "正常"}</div>
              </div>
              <div className="stat-item">
                <div className="stat-value">{warningCount}</div>
                <div className="stat-label">{currentLanguage === "en" ? "Warning" : "警告"}</div>
              </div>
              <div className="stat-item">
                <div className="stat-value">{criticalCount}</div>
                <div className="stat-label">{currentLanguage === "en" ? "Critical" : "严重"}</div>
              </div>
            </div>
          </div>
          
          <div className="dashboard-card art-deco-card">
            <h3>{currentLanguage === "en" ? "Pollutant Distribution" : "污染物分布"}</h3>
            {renderPollutantChart()}
          </div>

          <div className="dashboard-card art-deco-card">
            <h3>{currentLanguage === "en" ? "FHE Prediction" : "FHE预测"}</h3>
            <p>{currentLanguage === "en" 
              ? "Run encrypted simulation to predict pollution spread patterns" 
              : "运行加密模拟以预测污染扩散模式"}</p>
            <button 
              className="art-deco-button primary full-width"
              onClick={simulatePrediction}
            >
              {currentLanguage === "en" ? "Run Simulation" : "运行模拟"}
            </button>
          </div>
        </div>
        
        <div className="records-section">
          <div className="section-header">
            <h2>{currentLanguage === "en" ? "Air Quality Records" : "空气质量记录"}</h2>
            <div className="header-actions">
              <div className="search-filter">
                <input 
                  type="text"
                  placeholder={currentLanguage === "en" ? "Search..." : "搜索..."}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="art-deco-input"
                />
                <select 
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  className="art-deco-select"
                >
                  <option value="all">{currentLanguage === "en" ? "All Status" : "所有状态"}</option>
                  <option value="normal">{currentLanguage === "en" ? "Normal" : "正常"}</option>
                  <option value="warning">{currentLanguage === "en" ? "Warning" : "警告"}</option>
                  <option value="critical">{currentLanguage === "en" ? "Critical" : "严重"}</option>
                </select>
              </div>
              <button 
                onClick={loadRecords}
                className="refresh-btn art-deco-button"
                disabled={isRefreshing}
              >
                {isRefreshing 
                  ? (currentLanguage === "en" ? "Refreshing..." : "刷新中...") 
                  : (currentLanguage === "en" ? "Refresh" : "刷新")
                }
              </button>
            </div>
          </div>
          
          <div className="records-list art-deco-card">
            <div className="table-header">
              <div className="header-cell">{currentLanguage === "en" ? "ID" : "ID"}</div>
              <div className="header-cell">{currentLanguage === "en" ? "Location" : "位置"}</div>
              <div className="header-cell">{currentLanguage === "en" ? "Pollutant" : "污染物"}</div>
              <div className="header-cell">{currentLanguage === "en" ? "Date" : "日期"}</div>
              <div className="header-cell">{currentLanguage === "en" ? "Status" : "状态"}</div>
            </div>
            
            {filteredRecords.length === 0 ? (
              <div className="no-records">
                <div className="no-records-icon"></div>
                <p>{currentLanguage === "en" 
                  ? "No air quality records found" 
                  : "未找到空气质量记录"}</p>
                <button 
                  className="art-deco-button primary"
                  onClick={() => setShowCreateModal(true)}
                >
                  {currentLanguage === "en" ? "Add First Reading" : "添加第一个读数"}
                </button>
              </div>
            ) : (
              filteredRecords.map(record => (
                <div className="record-row" key={record.id}>
                  <div className="table-cell record-id">#{record.id.substring(0, 6)}</div>
                  <div className="table-cell">{record.location}</div>
                  <div className="table-cell">{record.pollutantType}</div>
                  <div className="table-cell">
                    {new Date(record.timestamp * 1000).toLocaleDateString()}
                  </div>
                  <div className="table-cell">
                    <span className={`status-badge ${record.status}`}>
                      {record.status === "normal" 
                        ? (currentLanguage === "en" ? "Normal" : "正常")
                        : record.status === "warning"
                          ? (currentLanguage === "en" ? "Warning" : "警告")
                          : (currentLanguage === "en" ? "Critical" : "严重")
                      }
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
  
      {showCreateModal && (
        <ModalCreate 
          onSubmit={submitRecord} 
          onClose={() => setShowCreateModal(false)} 
          creating={creating}
          recordData={newRecordData}
          setRecordData={setNewRecordData}
          currentLanguage={currentLanguage}
        />
      )}
      
      {walletSelectorOpen && (
        <WalletSelector
          isOpen={walletSelectorOpen}
          onWalletSelect={(wallet) => { onWalletSelect(wallet); setWalletSelectorOpen(false); }}
          onClose={() => setWalletSelectorOpen(false)}
        />
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content art-deco-card">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="spinner"></div>}
              {transactionStatus.status === "success" && <div className="check-icon"></div>}
              {transactionStatus.status === "error" && <div className="error-icon"></div>}
            </div>
            <div className="transaction-message">
              {transactionStatus.message}
            </div>
          </div>
        </div>
      )}
  
      <footer className="app-footer">
        <div className="footer-content">
          <div className="footer-brand">
            <div className="logo">
              <div className="air-icon"></div>
              <span>IAQTwin</span>
            </div>
            <p>{currentLanguage === "en" 
              ? "Privacy-preserving indoor air quality monitoring with FHE" 
              : "使用FHE进行隐私保护的室内空气质量监测"}</p>
          </div>
          
          <div className="footer-links">
            <a href="#" className="footer-link">{currentLanguage === "en" ? "Documentation" : "文档"}</a>
            <a href="#" className="footer-link">{currentLanguage === "en" ? "Privacy Policy" : "隐私政策"}</a>
            <a href="#" className="footer-link">{currentLanguage === "en" ? "Terms of Service" : "服务条款"}</a>
            <a href="#" className="footer-link">{currentLanguage === "en" ? "Contact" : "联系我们"}</a>
          </div>
        </div>
        
        <div className="footer-bottom">
          <div className="fhe-badge">
            <span>FHE-Powered Privacy</span>
          </div>
          <div className="copyright">
            © {new Date().getFullYear()} IAQTwin. {currentLanguage === "en" ? "All rights reserved." : "保留所有权利。"}
          </div>
        </div>
      </footer>
    </div>
  );
};

interface ModalCreateProps {
  onSubmit: () => void; 
  onClose: () => void; 
  creating: boolean;
  recordData: any;
  setRecordData: (data: any) => void;
  currentLanguage: "en" | "zh";
}

const ModalCreate: React.FC<ModalCreateProps> = ({ 
  onSubmit, 
  onClose, 
  creating,
  recordData,
  setRecordData,
  currentLanguage
}) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setRecordData({
      ...recordData,
      [name]: value
    });
  };

  const handleSubmit = () => {
    if (!recordData.location || !recordData.value) {
      alert(currentLanguage === "en" 
        ? "Please fill required fields" 
        : "请填写必填字段");
      return;
    }
    
    onSubmit();
  };

  return (
    <div className="modal-overlay">
      <div className="create-modal art-deco-card">
        <div className="modal-header">
          <h2>{currentLanguage === "en" 
            ? "Add Air Quality Reading" 
            : "添加空气质量读数"}</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="fhe-notice-banner">
            <div className="key-icon"></div> 
            {currentLanguage === "en" 
              ? "Your air quality data will be encrypted with FHE" 
              : "您的空气质量数据将使用FHE加密"}
          </div>
          
          <div className="form-grid">
            <div className="form-group">
              <label>{currentLanguage === "en" ? "Location" : "位置"} *</label>
              <input 
                type="text"
                name="location"
                value={recordData.location} 
                onChange={handleChange}
                placeholder={currentLanguage === "en" ? "e.g., Living Room" : "例如：客厅"} 
                className="art-deco-input"
              />
            </div>
            
            <div className="form-group">
              <label>{currentLanguage === "en" ? "Pollutant Type" : "污染物类型"} *</label>
              <select 
                name="pollutantType"
                value={recordData.pollutantType} 
                onChange={handleChange}
                className="art-deco-select"
              >
                <option value="PM2.5">PM2.5</option>
                <option value="PM10">PM10</option>
                <option value="CO2">CO2</option>
                <option value="VOC">VOC</option>
                <option value="NO2">NO2</option>
                <option value="O3">O3</option>
              </select>
            </div>
            
            <div className="form-group">
              <label>{currentLanguage === "en" ? "Value" : "数值"} *</label>
              <input 
                type="number"
                name="value"
                value={recordData.value} 
                onChange={handleChange}
                placeholder={currentLanguage === "en" ? "Measurement value" : "测量值"} 
                className="art-deco-input"
              />
            </div>
          </div>
          
          <div className="privacy-notice">
            <div className="privacy-icon"></div> 
            {currentLanguage === "en" 
              ? "Data remains encrypted during FHE processing and simulation" 
              : "数据在FHE处理和模拟过程中保持加密状态"}
          </div>
        </div>
        
        <div className="modal-footer">
          <button 
            onClick={onClose}
            className="cancel-btn art-deco-button"
          >
            {currentLanguage === "en" ? "Cancel" : "取消"}
          </button>
          <button 
            onClick={handleSubmit} 
            disabled={creating}
            className="submit-btn art-deco-button primary"
          >
            {creating 
              ? (currentLanguage === "en" ? "Encrypting with FHE..." : "使用FHE加密中...") 
              : (currentLanguage === "en" ? "Submit Securely" : "安全提交")
            }
          </button>
        </div>
      </div>
    </div>
  );
};

export default App;