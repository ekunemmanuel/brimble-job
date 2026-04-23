import React, { useState, useEffect, useRef } from "react";
import {
  Plus,
  Terminal,
  ExternalLink,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Loader2,
  GitBranch,
  Rocket,
  Copy,
  CopyCheck,
  Trash2,
  AlertCircle
} from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import axios from "axios";

const API_BASE = "/api";

interface Deployment {
  id: string;
  name: string;
  gitUrl: string;
  status: string;
  imageTag: string | null;
  createdAt: string;
  env?: Record<string, string>;
}

interface EnvVar {
  key: string;
  value: string;
}

const App: React.FC = () => {
  const queryClient = useQueryClient();
  const [gitUrl, setGitUrl] = useState("");
  const [appName, setAppName] = useState("");
  const [envVars, setEnvVars] = useState<EnvVar[]>([{ key: "", value: "" }]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [logs, setLogs] = useState<string>("");
  const logEndRef = useRef<HTMLDivElement>(null);
  const [islogscopied, setLogscopied] = useState<boolean>(false);
  const [deploymentToDelete, setDeploymentToDelete] = useState<Deployment | null>(null);

  const handleCopyLogs = () => {
    navigator.clipboard.writeText(logs);
    setLogscopied(true);
    setTimeout(() => setLogscopied(false), 2000);
  };

  const handleSelectDeployment = (d: Deployment) => {
    setSelectedId(d.id);
    setGitUrl(d.gitUrl);
    setAppName(d.name);
    
    if (d.env && Object.keys(d.env).length > 0) {
      const parsedEnvs = Object.entries(d.env).map(([k, v]) => ({ key: k, value: String(v) }));
      setEnvVars(parsedEnvs);
    } else {
      setEnvVars([{ key: "", value: "" }]);
    }
  };

  const handleNewDeployment = () => {
    setSelectedId(null);
    setGitUrl("");
    setAppName("");
    setEnvVars([{ key: "", value: "" }]);
  };

  // Fetch Deployments
  const { data: deployments, isLoading } = useQuery<Deployment[]>({
    queryKey: ["deployments"],
    queryFn: async () => {
      const res = await axios.get(`${API_BASE}/deployments`);
      return res.data;
    },
    refetchInterval: 3000, // Refresh every 3 seconds
  });

  // Create Deployment
  const deployMutation = useMutation({
    mutationFn: async (data: { gitUrl: string; name?: string; env?: Record<string, string> }) => {
      const res = await axios.post(`${API_BASE}/deploy`, data);
      return res.data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["deployments"] });
      // Keep it selected to show logs, but clear the URL/Env forms for new entries
      setSelectedId(data.id);
      setGitUrl("");
      setAppName("");
      setEnvVars([{ key: "", value: "" }]);
    },
  });

  // Delete Deployment
  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await axios.delete(`${API_BASE}/deployments/${id}`);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["deployments"] });
      handleNewDeployment();
      setDeploymentToDelete(null);
    },
  });

  // Handle Log Streaming
  useEffect(() => {
    if (!selectedId) return;

    setLogs(""); // Clear logs when switching
    const eventSource = new EventSource(
      `${API_BASE}/deployments/${selectedId}/logs`,
    );

    eventSource.onmessage = (event) => {
      setLogs((prev) => prev + event.data);
    };

    eventSource.onerror = () => {
      eventSource.close();
    };

    return () => {
      eventSource.close();
    };
  }, [selectedId]);

  // Scroll to bottom of logs
  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [logs]);

  const getStatusIcon = (status: string) => {
    switch (status) {
      case "RUNNING":
        return <CheckCircle2 className="w-5 h-5 text-emerald-400" />;
      case "FAILED":
        return <XCircle className="w-5 h-5 text-rose-400" />;
      case "PENDING":
      case "BUILDING":
      case "DEPLOYING":
        return <Loader2 className="w-5 h-5 text-blue-400 animate-spin" />;
      default:
        return null;
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "RUNNING":
        return "bg-emerald-500/10 text-emerald-400 border-emerald-500/20";
      case "FAILED":
        return "bg-rose-500/10 text-rose-400 border-rose-500/20";
      default:
        return "bg-blue-500/10 text-blue-400 border-blue-500/20";
    }
  };

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-zinc-100 font-sans selection:bg-blue-500/30">
      {/* Navbar */}
      <nav className="border-b border-zinc-800/50 bg-[#0a0a0a]/80 backdrop-blur-md sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-linear-to-br from-blue-500 to-indigo-600 rounded-lg flex items-center justify-center">
              <Rocket className="w-5 h-5 text-white" />
            </div>
            <span className="font-bold text-xl tracking-tight">
              Brimble <span className="text-zinc-500 font-normal">PaaS</span>
            </span>
          </div>
          <div className="flex items-center gap-4">
            <div className="h-8 w-px bg-zinc-800" />
            <span className="text-xs text-zinc-500 font-mono">v1.0.0-beta</span>
          </div>
        </div>
      </nav>

      <main className="max-w-7xl mx-auto px-6 py-10 grid grid-cols-1 lg:grid-cols-12 gap-10">
        {/* Left Column: Form & List */}
        <div className="lg:col-span-5 space-y-10">
          {/* Create Deployment */}
          <section className="bg-zinc-900/50 border border-zinc-800 p-6 rounded-2xl">
            <h2 className="text-lg font-semibold mb-6 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Plus className="w-5 h-5 text-blue-500" />
                {selectedId ? "Deployment Settings" : "New Deployment"}
              </div>
              {selectedId && (
                <button
                  onClick={handleNewDeployment}
                  className="text-xs text-blue-500 hover:text-blue-400 px-3 py-1.5 bg-blue-500/10 rounded-lg font-medium transition-colors"
                >
                  + New
                </button>
              )}
            </h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const envObj: Record<string, string> = {};
                envVars.forEach((v) => {
                  if (v.key.trim()) envObj[v.key.trim()] = v.value;
                });
                deployMutation.mutate({ gitUrl, name: appName, env: envObj });
              }}
              className="space-y-4"
            >
              <div>
                <label className="text-xs text-zinc-500 uppercase tracking-widest mb-1.5 block">
                  Repository URL
                </label>
                <div className="relative">
                  <GitBranch className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-600" />
                  <input
                    type="url"
                    placeholder="https://github.com/user/repo"
                    value={gitUrl}
                    onChange={(e) => setGitUrl(e.target.value)}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl py-3 pl-10 pr-4 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all placeholder:text-zinc-700"
                    required
                  />
                </div>
              </div>
              <div>
                <label className="text-xs text-zinc-500 uppercase tracking-widest mb-1.5 block">
                  Custom Name (Optional)
                </label>
                <input
                  type="text"
                  placeholder="my-awesome-app"
                  value={appName}
                  onChange={(e) => setAppName(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl py-3 px-4 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all placeholder:text-zinc-700"
                />
              </div>
              <div>
                <label className="text-xs text-zinc-500 uppercase tracking-widest mb-1.5 flex items-center justify-between">
                  <span>Environment Variables</span>
                  <button
                    type="button"
                    onClick={() => setEnvVars([...envVars, { key: "", value: "" }])}
                    className="text-blue-500 hover:text-blue-400 font-medium flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" /> Add
                  </button>
                </label>
                <div className="space-y-2 max-h-[160px] overflow-y-auto pr-2 scrollbar-thin scrollbar-thumb-zinc-800">
                  {envVars.map((env, index) => (
                    <div key={index} className="flex gap-2">
                      <input
                        type="text"
                        placeholder="KEY"
                        value={env.key}
                        onChange={(e) => {
                          const newEnvs = [...envVars];
                          newEnvs[index].key = e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "");
                          setEnvVars(newEnvs);
                        }}
                        onPaste={(e) => {
                          const pasteData = e.clipboardData.getData("text");
                          if (pasteData.includes("=")) {
                            e.preventDefault();
                            const lines = pasteData.split(/\r?\n/);
                            const newEnvs = [...envVars];
                            
                            if (!newEnvs[index].key && !newEnvs[index].value) {
                              newEnvs.splice(index, 1);
                            }

                            lines.forEach((line) => {
                              const match = line.match(/^([^=]+)=(.*)$/);
                              if (match) {
                                const [, key, value] = match;
                                newEnvs.push({
                                  key: key.trim().toUpperCase().replace(/[^A-Z0-9_]/g, ""),
                                  value: value.trim()
                                });
                              }
                            });
                            
                            if (newEnvs.length === 0) newEnvs.push({ key: "", value: "" });
                            setEnvVars(newEnvs);
                          }
                        }}
                        className="w-1/3 bg-zinc-950 border border-zinc-800 rounded-xl py-2 px-3 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all placeholder:text-zinc-700 text-sm font-mono"
                      />
                      <input
                        type="text"
                        placeholder="value"
                        value={env.value}
                        onChange={(e) => {
                          const newEnvs = [...envVars];
                          newEnvs[index].value = e.target.value;
                          setEnvVars(newEnvs);
                        }}
                        className="flex-1 bg-zinc-950 border border-zinc-800 rounded-xl py-2 px-3 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all placeholder:text-zinc-700 text-sm font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const newEnvs = envVars.filter((_, i) => i !== index);
                          setEnvVars(newEnvs.length ? newEnvs : [{ key: "", value: "" }]);
                        }}
                        className="p-2 text-zinc-500 hover:text-rose-400 transition-colors"
                      >
                        <XCircle className="w-5 h-5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
              <button
                type="submit"
                disabled={deployMutation.isPending}
                className="w-full bg-blue-600 hover:bg-blue-500 disabled:opacity-50 disabled:hover:bg-blue-600 text-white font-semibold py-3 rounded-xl transition-all flex items-center justify-center gap-2 shadow-lg shadow-blue-900/20"
              >
                {deployMutation.isPending ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Rocket className="w-4 h-4" />
                )}
                {selectedId ? "Redeploy to Production" : "Deploy to Production"}
              </button>
            </form>
          </section>

          {/* List Deployments */}
          <section>
            <h2 className="text-lg font-semibold mb-6 flex items-center gap-2">
              <RefreshCw
                className={`w-5 h-5 text-blue-500 ${isLoading ? "animate-spin" : ""}`}
              />
              Active Deployments
            </h2>
            <div className="space-y-3 max-h-[350px] overflow-y-auto pr-2 scrollbar-thin scrollbar-thumb-zinc-800">
              {deployments?.map((d) => (
                <div
                  key={d.id}
                  onClick={() => handleSelectDeployment(d)}
                  className={`group p-4 rounded-xl border transition-all cursor-pointer ${
                    selectedId === d.id
                      ? "bg-blue-500/5 border-blue-500/50 shadow-inner"
                      : "bg-zinc-900/30 border-zinc-800 hover:border-zinc-700"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div
                        className={`p-2 rounded-lg ${getStatusColor(d.status)} border`}
                      >
                        {getStatusIcon(d.status)}
                      </div>
                      <div>
                        <h3 className="font-medium">{d.name}</h3>
                        <p className="text-xs text-zinc-500 mt-0.5 truncate max-w-[150px] font-mono">
                          {d.imageTag || "No tag yet"}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {d.status === "RUNNING" && (
                        <a
                          href={`http://${d.name}.localhost`}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="p-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-white rounded-lg transition-colors"
                        >
                          <ExternalLink className="w-4 h-4" />
                        </a>
                      )}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeploymentToDelete(d);
                        }}
                        className="p-2 bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 rounded-lg transition-colors"
                        title="Delete Deployment"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
              {deployments?.length === 0 && (
                <div className="py-20 text-center border-2 border-dashed border-zinc-800 rounded-2xl">
                  <p className="text-zinc-500">No deployments found.</p>
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Right Column: Logs */}
        <div className="lg:col-span-7">
          <div className="bg-[#0f0f11] border border-zinc-800 rounded-2xl flex flex-col h-[700px] overflow-hidden shadow-2xl">
            <div className="p-4 border-b border-zinc-800 bg-zinc-900/50 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Terminal className="w-4 h-4 text-zinc-400" />
                <span className="text-sm font-medium text-zinc-300">
                  Deployment Logs
                </span>
              </div>
              {selectedId && (
                <div className="flex items-center gap-3">
                  <button
                    onClick={handleCopyLogs}
                    className="text-zinc-500 hover:text-zinc-300 transition-colors p-1"
                    title="Copy Logs"
                  >
                    {islogscopied ? <CopyCheck className="w-4 h-4 text-green-500" /> : <Copy className="w-4 h-4" />}
                  </button>
                  <span className="text-[10px] uppercase tracking-widest text-zinc-500 font-mono">
                    ID: {selectedId.slice(0, 8)}
                  </span>
                </div>
              )}
            </div>
            <div className="flex-1 overflow-y-auto p-6 font-mono text-[13px] leading-relaxed scrollbar-thin scrollbar-thumb-zinc-800">
              {!selectedId ? (
                <div className="h-full flex flex-col items-center justify-center text-zinc-600 gap-4 opacity-50">
                  <Terminal className="w-12 h-12" />
                  <p>Select a deployment to view real-time logs</p>
                </div>
              ) : (
                <pre className="text-zinc-300 whitespace-pre-wrap">
                  {logs || "Waiting for logs..."}
                  <div ref={logEndRef} />
                </pre>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* Delete Confirmation Modal */}
      {deploymentToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-6">
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl max-w-md w-full p-6 shadow-2xl">
            <div className="flex items-center gap-4 text-rose-500 mb-4">
              <div className="p-3 bg-rose-500/10 rounded-full">
                <AlertCircle className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-white">Delete Deployment</h3>
            </div>
            <p className="text-zinc-400 text-sm mb-6 leading-relaxed">
              Are you sure you want to delete <span className="font-mono text-zinc-300 bg-zinc-800 px-1 py-0.5 rounded">{deploymentToDelete.name}</span>? 
              This will permanently stop the container and remove all logs. This action cannot be undone.
            </p>
            <div className="flex items-center justify-end gap-3">
              <button
                onClick={() => setDeploymentToDelete(null)}
                className="px-4 py-2 text-sm font-medium text-zinc-400 hover:text-white transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => deleteMutation.mutate(deploymentToDelete.id)}
                disabled={deleteMutation.isPending}
                className="px-4 py-2 text-sm font-medium bg-rose-600 hover:bg-rose-500 text-white rounded-lg transition-colors flex items-center gap-2 disabled:opacity-50"
              >
                {deleteMutation.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
                Yes, delete it
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
