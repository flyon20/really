import { Canvas } from '@react-three/fiber';
import { Line, OrbitControls } from '@react-three/drei';
import { Component, type ReactNode } from 'react';
import type { PickPlan, Point, Warehouse } from '../types';

class SceneBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <div className="empty-state">当前设备无法初始化 3D，请切回 2D 网格继续操作。</div>
    ) : (
      this.props.children
    );
  }
}

export default function WarehouseScene({
  warehouse,
  plan,
  step,
  onSelect,
}: {
  warehouse: Warehouse;
  plan: PickPlan | null;
  step: number;
  onSelect: (point: Point) => void;
}) {
  const cx = (warehouse.width - 1) / 2,
    cy = (warehouse.height - 1) / 2;
  const walker = plan?.route[step];
  return (
    <SceneBoundary>
      <div className="scene" aria-label="仓库三维视图，拖动旋转、滚轮缩放">
        <Canvas
          camera={{ position: [18, 22, 21], fov: 44 }}
          dpr={[1, 1.5]}
          frameloop="demand"
          shadows
        >
          <color attach="background" args={['#f2f6f4']} />
          <ambientLight intensity={1.6} />
          <directionalLight
            position={[8, 20, 8]}
            intensity={2.2}
            castShadow
            shadow-mapSize={[1024, 1024]}
          />
          <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
            <planeGeometry args={[warehouse.width + 1, warehouse.height + 1]} />
            <meshStandardMaterial color="#e7ede9" />
          </mesh>
          <gridHelper
            args={[
              Math.max(warehouse.width, warehouse.height),
              Math.max(warehouse.width, warehouse.height),
              '#baccc2',
              '#d4dfd8',
            ]}
            position={[0, 0.015, 0]}
          />
          {warehouse.locations.map((loc) => {
            const height =
              loc.storage_type === 'RACK' ? 1.9 : loc.storage_type === 'FLOOR' ? 0.35 : 1.1;
            return (
              <group
                key={loc.id}
                position={[loc.x - cx, 0, loc.y - cy]}
                onClick={(event) => {
                  event.stopPropagation();
                  onSelect(loc);
                }}
              >
                <mesh position={[0, height / 2, 0]} castShadow receiveShadow>
                  <boxGeometry args={[0.78, height, 0.78]} />
                  <meshStandardMaterial
                    color={
                      loc.storage_type === 'RACK'
                        ? '#7fa8cf'
                        : loc.storage_type === 'FLOOR'
                          ? '#78bca0'
                          : '#89968e'
                    }
                    roughness={0.75}
                    transparent
                    opacity={0.9}
                  />
                </mesh>
                {loc.storage_type === 'RACK' &&
                  [0.2, 0.85, 1.5].map((y) => (
                    <mesh key={y} position={[0, y, 0]}>
                      <boxGeometry args={[0.83, 0.06, 0.83]} />
                      <meshStandardMaterial color="#476c91" />
                    </mesh>
                  ))}
              </group>
            );
          })}
          <mesh position={[-cx, 0.05, -cy]} rotation={[-Math.PI / 2, 0, 0]}>
            <circleGeometry args={[0.5, 32]} />
            <meshStandardMaterial color="#16644f" />
          </mesh>
          {plan && (
            <Line
              points={plan.route.map((p) => [p.x - cx, 0.12, p.y - cy] as [number, number, number])}
              color="#d78031"
              lineWidth={3}
            />
          )}
          {walker && (
            <mesh position={[walker.x - cx, 0.4, walker.y - cy]} castShadow>
              <sphereGeometry args={[0.25, 16, 16]} />
              <meshStandardMaterial color="#164d40" />
            </mesh>
          )}
          <OrbitControls
            makeDefault
            minDistance={6}
            maxDistance={65}
            maxPolarAngle={Math.PI / 2.1}
            target={[0, 0, 0]}
          />
        </Canvas>
        <div className="scene-hint">拖动旋转 · 滚轮缩放 · 点击库位查看属性</div>
      </div>
    </SceneBoundary>
  );
}
